import { getEntries } from "../lib/storage.js";
import { posterCard } from "../components/poster-card.js";
import { escapeHtml } from "../lib/text.js";
import { getLanguage, getTmdbLanguage, t } from "../lib/i18n.js";
import { requestTmdb } from "../lib/tmdb.js";

const localizedMediaCache = new Map();

function needsEnglishTitle(entry) {
  const mediaLanguage = entry.media?._kou_watched_language;
  const title = entry.type === "tv" ? entry.media?.name : entry.media?.title;
  return getLanguage() === "en" &&
    mediaLanguage !== "en-US" &&
    (mediaLanguage === "zh-CN" || /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u.test(title || ""));
}

function getEnglishMedia(entry) {
  const cacheKey = `${entry.type}:${entry.media.id}:en-US`;
  if (!localizedMediaCache.has(cacheKey)) {
    const request = requestTmdb({
      operation: "media",
      type: entry.type,
      id: entry.media.id,
      language: "en-US",
    }).then((media) => ({ ...media, _kou_watched_language: "en-US" }))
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
          <select id="library-filter" class="filter-select" aria-label="${t("filterStatus")}">
            <option value="all">${t("allStatus")}</option><option value="watchlist">${t("wantToWatch")}</option>
            <option value="watching">${t("statWatching")}</option><option value="completed">${t("statFinished")}</option>
            <option value="dropped">${t("dropped")}</option>
          </select>
          <select id="library-kind" class="filter-select" aria-label="${t("filterType")}">
            <option value="all">${t("allTypes")}</option><option value="movie">${t("movie")}</option><option value="tv">${t("tv")}</option>
          </select>
          <select id="library-sort" class="filter-select" aria-label="${t("sortLibrary")}">
            <option value="updated">${t("recent")}</option><option value="rating">${t("myRating")}</option><option value="title">${t("titleSort")}</option>
          </select>
        </div>
      </div>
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
      (kind === "all" || entry.type === kind));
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
        const titleA = a.type === "tv" ? a.media.name : a.media.title;
        const titleB = b.type === "tv" ? b.media.name : b.media.title;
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
  }

  root.querySelectorAll("#library-filter, #library-kind, #library-sort")
    .forEach((select) => select.addEventListener("change", render));
  grid.addEventListener("click", (event) => {
    const card = event.target.closest("[data-open]");
    if (card) onOpen(card.dataset.open);
  });

  return { render };
}
