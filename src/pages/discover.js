import { requestTmdb } from "../lib/tmdb.js";
import { getEntries } from "../lib/storage.js";
import { posterCard } from "../components/poster-card.js";
import { escapeHtml } from "../lib/text.js";
import { getLanguage, t } from "../lib/i18n.js";

const countries = [
  ["US", "United States", "美国"], ["GB", "United Kingdom", "英国"],
  ["JP", "Japan", "日本"], ["KR", "South Korea", "韩国"],
  ["CN", "China", "中国"], ["IN", "India", "印度"],
  ["FR", "France", "法国"], ["DE", "Germany", "德国"],
  ["IT", "Italy", "意大利"], ["ES", "Spain", "西班牙"],
  ["CA", "Canada", "加拿大"], ["AU", "Australia", "澳大利亚"],
  ["HK", "Hong Kong", "香港"], ["TW", "Taiwan", "台湾"],
  ["TH", "Thailand", "泰国"], ["SG", "Singapore", "新加坡"],
  ["MY", "Malaysia", "马来西亚"],
];
const languages = [
  ["en", "English", "英语"], ["zh", "Chinese", "中文"],
  ["ja", "Japanese", "日语"], ["ko", "Korean", "韩语"],
  ["hi", "Hindi", "印地语"], ["fr", "French", "法语"],
  ["de", "German", "德语"], ["es", "Spanish", "西班牙语"],
  ["it", "Italian", "意大利语"], ["pt", "Portuguese", "葡萄牙语"],
  ["th", "Thai", "泰语"], ["ar", "Arabic", "阿拉伯语"],
  ["ru", "Russian", "俄语"], ["cn", "Cantonese", "粤语"],
];
const streamingServices = [
  ["8", "Netflix"], ["9", "Prime Video"], ["337", "Disney+"],
  ["350", "Apple TV+"], ["15", "Hulu"], ["1899", "Max"],
  ["531", "Paramount+"], ["283", "Crunchyroll"],
];

function option(value, label, selected = false) {
  return `<option value="${escapeHtml(value)}"${selected ? " selected" : ""}>${escapeHtml(label)}</option>`;
}

export function mountDiscoverPage(root, { onOpen }) {
  root.innerHTML = renderMarkup();
  const grid = root.querySelector("#results-grid");
  const loading = root.querySelector("#loading");
  const empty = root.querySelector("#empty-results");
  const genreSelect = root.querySelector("#filter-genre");
  const searchForm = root.querySelector("#discover-search-form");
  const searchInput = root.querySelector("#discover-search");
  let type = "all";
  let query = "";

  function renderMarkup() {
    const currentYear = new Date().getFullYear();
    return `
    <section class="content-section discover-section">
      <form id="discover-search-form" class="discover-search">
        <span class="discover-search-icon" aria-hidden="true">⌕</span>
        <input id="discover-search" type="search" placeholder="${t("searchMediaPlaceholder")}" autocomplete="off" />
        <button type="submit" class="button button-primary">${t("searchButton")}</button>
      </form>
      <div class="section-heading">
        <div><p class="eyebrow">${t("fromHere")}</p><h2 id="results-title">${t("trending")}</h2></div>
        <div class="section-controls">
          <div class="segmented" id="discovery-tabs" aria-label="${t("all")}">
            <button class="selected" data-type="all">${t("all")}</button>
            <button data-type="movie">${t("movie")}</button>
            <button data-type="tv">${t("tv")}</button>
          </div>
        </div>
      </div>
      <form id="discovery-filters" class="discovery-filters">
        <label><span>${t("year")}</span><select id="filter-year" class="filter-select">${option("", t("allYears"))}${Array.from({ length: currentYear - 1899 }, (_, index) => currentYear - index).map((year) => option(year, year)).join("")}</select></label>
        <label><span>${t("country")}</span><select id="filter-country" class="filter-select">${option("", t("allCountries"))}${countries.map(([code, en, zh]) => option(code, getLanguage() === "en" ? en : zh)).join("")}</select></label>
        <label><span>${t("originalLanguage")}</span><select id="filter-language" class="filter-select">${option("", t("allLanguages"))}${languages.map(([code, en, zh]) => option(code, getLanguage() === "en" ? en : zh)).join("")}</select></label>
        <label><span>${t("genre")}</span><select id="filter-genre" class="filter-select" disabled>${option("", t("chooseMediaForGenre"))}</select></label>
        <label><span>${t("streamingPlatform")}</span><select id="filter-platform" class="filter-select">${option("", t("allPlatforms"))}${streamingServices.map(([id, name]) => option(id, name)).join("")}</select></label>
        <label><span>${t("streamingRegion")}</span><select id="filter-region" class="filter-select">${countries.map(([code, en, zh]) => option(code, getLanguage() === "en" ? en : zh, code === "MY")).join("")}</select></label>
        <div class="filter-actions">
          <button type="submit" class="button button-primary">${t("applyFilters")}</button>
          <button type="reset" id="clear-filters" class="filter-reset">${t("clearFilters")}</button>
        </div>
      </form>
      <div id="results-grid" class="poster-grid" aria-live="polite"></div>
      <div id="empty-results" class="empty-state hidden">
        <span class="empty-icon">⌕</span><h3>${t("noResults")}</h3><p>${t("noResultsHint")}</p>
      </div>
      <div id="loading" class="loading-state hidden"><span class="spinner"></span> ${t("loading")}</div>
    </section>`;
  }

  async function load() {
    query = "";
    searchInput.value = "";
    document.querySelector("#search-input").value = "";
    await fetchResults({ operation: "trending", type }, t("trending"));
  }

  async function search(value) {
    query = value.trim();
    searchInput.value = query;
    document.querySelector("#search-input").value = query;
    if (!query) return applyFilters();
    await applyFilters();
  }

  async function applyFilters() {
    query = searchInput.value.trim();
    const filters = {
      operation: "discover",
      type,
      year: root.querySelector("#filter-year").value,
      country: root.querySelector("#filter-country").value,
      original_language: root.querySelector("#filter-language").value,
      genres: genreSelect.value,
      provider: root.querySelector("#filter-platform").value,
      watch_region: root.querySelector("#filter-region").value,
      query,
    };
    for (const key of Object.keys(filters)) {
      if (!filters[key]) delete filters[key];
    }
    const hasFilters = Boolean(filters.year || filters.country || filters.original_language ||
      filters.genres || filters.provider);
    const operation = query && !hasFilters ? "search" : "discover";
    if (operation === "search") {
      filters.operation = "search";
      delete filters.year;
      delete filters.country;
      delete filters.original_language;
      delete filters.genres;
      delete filters.provider;
      delete filters.watch_region;
    }
    const heading = query
      ? `${t("searchResults")}: “${query}”`
      : (type === "all" ? t("trending") : `${t("discover")} ${type === "movie" ? t("movie") : t("tv")}`);
    await fetchResults(filters, heading);
  }

  async function fetchResults(params, heading) {
    loading.classList.remove("hidden");
    empty.classList.add("hidden");
    try {
      const [data, entries] = await Promise.all([requestTmdb(params), getEntries()]);
      const savedKeys = new Set(entries.map((entry) => entry.key));
      const items = (data.results || []).filter((item) => item.media_type !== "person");
      if (params.operation === "trending") root.querySelector("#results-title").textContent = heading;
      grid.innerHTML = items.map((item) => {
        const itemType = type === "all" ? item.media_type || "movie" : type;
        const key = `${itemType}:${item.id}`;
        return posterCard(item, { type: itemType, saved: savedKeys.has(key) });
      }).join("");
      empty.classList.toggle("hidden", items.length > 0);
      if (params.operation !== "trending") root.querySelector("#results-title").textContent = heading;
    } catch (error) {
      grid.innerHTML = `<div class="inline-error">${escapeHtml(error.message)}</div>`;
    } finally {
      loading.classList.add("hidden");
    }
  }

  root.querySelector("#discovery-tabs").addEventListener("click", async (event) => {
    const button = event.target.closest("[data-type]");
    if (!button) return;
    type = button.dataset.type;
    root.querySelectorAll("#discovery-tabs button").forEach((tab) =>
      tab.classList.toggle("selected", tab === button));
    await loadGenres();
    await applyFilters();
  });
  searchForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    await search(searchInput.value);
  });
  root.querySelector("#discovery-filters").addEventListener("submit", async (event) => {
    event.preventDefault();
    await applyFilters();
  });
  root.querySelector("#discovery-filters").addEventListener("reset", () => {
    query = "";
    searchInput.value = "";
    document.querySelector("#search-input").value = "";
    root.querySelector("#filter-region").value = "MY";
    setTimeout(() => applyFilters(), 0);
  });
  async function loadGenres() {
    if (type === "all") {
      genreSelect.innerHTML = option("", t("chooseMediaForGenre"));
      genreSelect.disabled = true;
      return;
    }
    genreSelect.disabled = true;
    genreSelect.innerHTML = option("", t("loading"));
    try {
      const data = await requestTmdb({ operation: "genres", type });
      genreSelect.innerHTML = option("", t("allGenres")) +
        (data.genres || []).map((genre) => option(genre.id, genre.name)).join("");
      genreSelect.disabled = false;
    } catch (error) {
      genreSelect.innerHTML = option("", t("tmdbError"));
      grid.innerHTML = `<div class="inline-error">${escapeHtml(error.message)}</div>`;
    }
  }
  grid.addEventListener("click", (event) => {
    const card = event.target.closest("[data-open]");
    if (card) onOpen(card.dataset.open);
  });

  return {
    load,
    search,
  };
}
