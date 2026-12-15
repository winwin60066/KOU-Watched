import { deleteCollection, getCollections, getEntries, saveCollection } from "../lib/storage.js";
import { posterCard } from "../components/poster-card.js";
import { escapeHtml } from "../lib/text.js";
import { getLanguage, getTmdbLanguage, t } from "../lib/i18n.js";
import { requestTmdb } from "../lib/tmdb.js";
import { makeSearchableSelect } from "../lib/searchable-select.js";
import { showToast } from "../lib/toast.js";
import { titleOf, tmdbTypeOf } from "../lib/media.js";

const localizedMediaCache = new Map();

function needsEnglishTitle(entry) {
  const mediaLanguage = entry.media?._kou_watched_language;
  const title = titleOf(entry.media || {}, entry.type);
  return getLanguage() === "en" &&
    mediaLanguage !== "en-US" &&
    (mediaLanguage === "zh-CN" || /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u.test(title || ""));
}

function isAnimeEntry(entry) {
  if (entry.type === "anime") return true;
  return (entry.media?.genres || []).some((genre) => genre.id === 16) ||
    (entry.media?.genre_ids || []).includes(16);
}

function getEnglishMedia(entry) {
  const tmdbType = tmdbTypeOf(entry.media, entry.type);
  const cacheKey = `${tmdbType}:${entry.media.id}:en-US`;
  if (!localizedMediaCache.has(cacheKey)) {
    const request = requestTmdb({
      operation: "media",
      type: tmdbType,
      id: entry.media.id,
      language: "en-US",
    }).then((media) => ({ ...media, media_type: tmdbType, _kou_watched_language: "en-US" }))
      .catch((error) => {
        localizedMediaCache.delete(cacheKey);
        throw error;
      });
    localizedMediaCache.set(cacheKey, request);
  }
  return localizedMediaCache.get(cacheKey);
}

export function mountLibraryPage(root, { onOpen }) {
  root.innerHTML = `
    <section class="content-section library-section">
      <div class="section-heading">
        <div><p class="eyebrow">${t("libraryEyebrow")}</p><h2>${t("libraryTitle")}</h2></div>
        <div class="section-controls">
          <select id="library-filter" class="filter-select searchable-filter" aria-label="${t("filterStatus")}">
            <option value="all">${t("allStatus")}</option><option value="watchlist">${t("wantToWatch")}</option>
            <option value="watching">${t("statWatching")}</option><option value="completed">${t("statFinished")}</option>
            <option value="dropped">${t("dropped")}</option>
          </select>
          <select id="library-kind" class="filter-select searchable-filter" aria-label="${t("filterType")}">
            <option value="all">${t("allTypes")}</option><option value="movie">${t("movie")}</option><option value="tv">${t("tv")}</option><option value="anime">${t("anime")}</option>
          </select>
          <select id="library-sort" class="filter-select searchable-filter" aria-label="${t("sortLibrary")}">
            <option value="updated">${t("recent")}</option><option value="rating">${t("myRating")}</option><option value="title">${t("titleSort")}</option>
          </select>
        </div>
      </div>
      <section class="custom-collections" aria-labelledby="collections-heading">
        <div class="collections-heading">
          <div><p class="eyebrow">${t("collectionsEyebrow")}</p><h3 id="collections-heading">${t("collectionsTitle")}</h3></div>
          <form id="collection-create-form" class="collection-create-form">
            <input name="title" maxlength="60" required placeholder="${t("collectionNamePlaceholder")}" aria-label="${t("collectionNamePlaceholder")}" />
            <button type="submit" class="button button-primary">${t("createCollection")}</button>
          </form>
        </div>
        <div id="collection-list" class="collection-list"></div>
        <section id="collection-detail" class="collection-detail hidden">
          <div class="collection-detail-heading">
            <h4 id="collection-detail-title"></h4>
            <button id="delete-collection" class="text-button collection-delete" type="button">${t("deleteCollection")}</button>
          </div>
          <form id="collection-search-form" class="collection-search-form">
            <input id="collection-search" type="search" maxlength="100" placeholder="${t("searchToAdd")}" autocomplete="off" />
            <button type="submit" class="button button-primary">${t("searchButton")}</button>
          </form>
          <div id="collection-search-results" class="collection-search-results"></div>
          <div id="collection-items" class="collection-items poster-grid"></div>
        </section>
      </section>
      <section class="collection-analysis" aria-label="${t("libraryEyebrow")}">
        <article class="analysis-card analysis-total">
          <span>${t("savedAnalysis")}</span><strong id="analysis-total">0</strong><small>${t("libraryTitle")}</small>
        </article>
        <article class="analysis-card analysis-watching">
          <span>${t("watchingAnalysis")}</span><strong id="analysis-watching">0</strong><small id="analysis-watching-share">0%</small>
        </article>
        <article class="analysis-card analysis-completed">
          <span>${t("finishedAnalysis")}</span><strong id="analysis-completed">0</strong><small id="analysis-completed-share">0%</small>
        </article>
      </section>
      <div id="library-grid" class="poster-grid"></div>
      <div id="empty-library" class="empty-state hidden">
        <span class="empty-icon">＋</span><h3>${t("emptyLibrary")}</h3>
        <p>${t("emptyLibraryHint")}</p>
        <a href="#discover" class="button button-primary">${t("discoverMedia")}</a>
      </div>
    </section>`;

  const grid = root.querySelector("#library-grid");
  const empty = root.querySelector("#empty-library");
  const collectionList = root.querySelector("#collection-list");
  const collectionDetail = root.querySelector("#collection-detail");
  const collectionSearchResults = root.querySelector("#collection-search-results");
  const collectionItems = root.querySelector("#collection-items");
  let selectedCollectionId = "";
  let collections = [];
  let searchResults = new Map();
  root.querySelectorAll(".searchable-filter").forEach(makeSearchableSelect);

  async function render() {
    let entries;
    try {
      entries = await getEntries();
    } catch (error) {
      grid.innerHTML = `<div class="inline-error">${escapeHtml(error.message)}</div>`;
      empty.classList.add("hidden");
      return;
    }
    const status = root.querySelector("#library-filter").value;
    const kind = root.querySelector("#library-kind").value;
    const sort = root.querySelector("#library-sort").value;
    let filtered = entries.filter((entry) =>
      (status === "all" || entry.status === status) &&
      (kind === "all" || (kind === "anime" ? isAnimeEntry(entry) : entry.type === kind)));
    const translationErrors = [];
    if (getLanguage() === "en") {
      const needsTranslation = filtered.filter(needsEnglishTitle);
      for (let index = 0; index < needsTranslation.length; index += 6) {
        const batch = await Promise.allSettled(
          needsTranslation.slice(index, index + 6).map(async (entry) => {
            entry.displayMedia = await getEnglishMedia(entry);
          }),
        );
        batch.forEach((result, batchIndex) => {
          if (result.status === "rejected") {
            translationErrors.push(needsTranslation[index + batchIndex]);
          }
        });
      }
      filtered = filtered.map((entry) => entry.displayMedia
        ? { ...entry, media: entry.displayMedia }
        : entry);
    }
    filtered.sort((a, b) => {
      if (sort === "rating") return (b.rating || 0) - (a.rating || 0);
      if (sort === "title") {
        const titleA = titleOf(a.media, a.type) || "";
        const titleB = titleOf(b.media, b.type) || "";
        return titleA.localeCompare(titleB, getLanguage() === "en" ? "en" : "zh");
      }
      return (b.updatedAt || 0) - (a.updatedAt || 0);
    });

    grid.innerHTML = [
      translationErrors.length
        ? `<div class="inline-error">${escapeHtml(t("translationFailed", { count: translationErrors.length }))}</div>`
        : "",
      ...filtered.map((entry) => posterCard(entry.media, { type: entry.type, saved: entry })),
    ].join("");
    empty.classList.toggle("hidden", entries.length > 0);
    if (!filtered.length && entries.length) {
      grid.innerHTML = `<div class="inline-empty">${t("noFilterResults")}</div>`;
    }
    document.querySelector("#saved-count").textContent = entries.length;
    const watching = entries.filter((entry) => entry.status === "watching").length;
    const completed = entries.filter((entry) => entry.status === "completed").length;
    root.querySelector("#analysis-total").textContent = entries.length;
    root.querySelector("#analysis-watching").textContent = watching;
    root.querySelector("#analysis-completed").textContent = completed;
    root.querySelector("#analysis-watching-share").textContent =
      `${entries.length ? Math.round((watching / entries.length) * 100) : 0}%`;
    root.querySelector("#analysis-completed-share").textContent =
      `${entries.length ? Math.round((completed / entries.length) * 100) : 0}%`;
    await renderCollections();
  }

  async function renderCollections() {
    try {
      collections = await getCollections();
    } catch (error) {
      collectionList.innerHTML = `<div class="inline-error">${escapeHtml(error.message)}</div>`;
      collectionDetail.classList.add("hidden");
      return;
    }
    collectionList.innerHTML = collections.length
      ? collections.map((collection) => `
        <div class="collection-chip">
          <button type="button" data-select-collection="${escapeHtml(collection.id)}" class="${collection.id === selectedCollectionId ? "selected" : ""}">
            ${escapeHtml(collection.title)} <small>${collection.items.length}</small>
          </button>
          <button type="button" data-delete-collection="${escapeHtml(collection.id)}" class="collection-chip-delete" aria-label="${t("deleteCollection")}">×</button>
        </div>`).join("")
      : `<p class="collection-empty">${t("noCollections")}</p>`;
    const selected = collections.find((collection) => collection.id === selectedCollectionId);
    collectionDetail.classList.toggle("hidden", !selected);
    if (!selected) return;
    root.querySelector("#collection-detail-title").textContent = selected.title;
    collectionItems.innerHTML = selected.items.map((item, index) => `
      <div class="collection-item">
        ${posterCard(item.media, { type: item.type })}
        <button type="button" class="collection-item-remove" data-remove-item="${index}">${t("removeFromCollection")}</button>
      </div>`).join("");
  }

  root.querySelector("#collection-create-form").addEventListener("submit", async (event) => {
    event.preventDefault();
    const form = event.currentTarget;
    const title = String(new FormData(form).get("title") || "").trim();
    if (!title) return;
    const collection = { id: crypto.randomUUID(), title, items: [], updatedAt: Date.now() };
    try {
      await saveCollection(collection);
      selectedCollectionId = collection.id;
      form.reset();
      await renderCollections();
    } catch (error) {
      showToast(t("saveFailed", { error: error.message }));
    }
  });
  collectionList.addEventListener("click", async (event) => {
    const selectButton = event.target.closest("[data-select-collection]");
    if (selectButton) {
      selectedCollectionId = selectButton.dataset.selectCollection;
      await renderCollections();
      return;
    }
    const deleteButton = event.target.closest("[data-delete-collection]");
    if (!deleteButton) return;
    const collection = collections.find((item) => item.id === deleteButton.dataset.deleteCollection);
    if (!collection || !window.confirm(t("confirmDeleteCollection", { title: collection.title }))) return;
    try {
      await deleteCollection(collection.id);
      if (selectedCollectionId === collection.id) selectedCollectionId = "";
      await renderCollections();
    } catch (error) {
      showToast(t("removeFailed", { error: error.message }));
    }
  });
  root.querySelector("#delete-collection").addEventListener("click", async () => {
    const collection = collections.find((item) => item.id === selectedCollectionId);
    if (!collection || !window.confirm(t("confirmDeleteCollection", { title: collection.title }))) return;
    try {
      await deleteCollection(collection.id);
      selectedCollectionId = "";
      await renderCollections();
    } catch (error) {
      showToast(t("removeFailed", { error: error.message }));
    }
  });
  root.querySelector("#collection-search-form").addEventListener("submit", async (event) => {
    event.preventDefault();
    const query = root.querySelector("#collection-search").value.trim();
    if (!query) return;
    collectionSearchResults.innerHTML = `<p class="collection-empty">${t("loading")}</p>`;
    try {
      const data = await requestTmdb({ operation: "search", type: "all", query });
      searchResults = new Map();
      collectionSearchResults.innerHTML = (data.results || [])
        .filter((item) => item.media_type === "movie" || item.media_type === "tv")
        .map((item) => {
          const type = item.media_type;
          const key = `${type}:${item.id}`;
          searchResults.set(key, { type, media: item });
          return `<div class="collection-search-result">
            ${posterCard(item, { type })}
            <button type="button" class="button button-primary" data-add-item="${escapeHtml(key)}">${t("addToCollection")}</button>
          </div>`;
        }).join("") || `<p class="collection-empty">${t("noResults")}</p>`;
    } catch (error) {
      collectionSearchResults.innerHTML = `<div class="inline-error">${escapeHtml(error.message)}</div>`;
    }
  });
  collectionSearchResults.addEventListener("click", async (event) => {
    const card = event.target.closest("[data-open]");
    if (card) {
      onOpen(card.dataset.open);
      return;
    }
    const button = event.target.closest("[data-add-item]");
    if (!button) return;
    const collection = collections.find((item) => item.id === selectedCollectionId);
    const item = searchResults.get(button.dataset.addItem);
    if (!collection || !item) return;
    if (collection.items.some((entry) => `${entry.type}:${entry.media.id}` === button.dataset.addItem)) {
      showToast(t("alreadyInCollection"));
      return;
    }
    try {
      await saveCollection({
        ...collection,
        items: [...collection.items, item],
        updatedAt: Date.now(),
      });
      await renderCollections();
      showToast(t("addedToCollection"));
    } catch (error) {
      showToast(t("saveFailed", { error: error.message }));
    }
  });
  collectionItems.addEventListener("click", async (event) => {
    const card = event.target.closest("[data-open]");
    if (card) {
      onOpen(card.dataset.open);
      return;
    }
    const button = event.target.closest("[data-remove-item]");
    const collection = collections.find((item) => item.id === selectedCollectionId);
    if (!button || !collection) return;
    try {
      await saveCollection({
        ...collection,
        items: collection.items.filter((_, index) => index !== Number(button.dataset.removeItem)),
        updatedAt: Date.now(),
      });
      await renderCollections();
    } catch (error) {
      showToast(t("removeFailed", { error: error.message }));
    }
  });

  root.querySelectorAll("#library-filter, #library-kind, #library-sort")
    .forEach((select) => select.addEventListener("change", render));
  grid.addEventListener("click", (event) => {
    const card = event.target.closest("[data-open]");
    if (card) onOpen(card.dataset.open);
  });

  return { render };
}
