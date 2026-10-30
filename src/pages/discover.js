import { requestTmdb } from "../lib/tmdb.js";
import { getEntries } from "../lib/storage.js";
import { posterCard } from "../components/poster-card.js";
import { escapeHtml } from "../lib/text.js";

export function mountDiscoverPage(root, { onOpen }) {
  root.innerHTML = `
    <section class="hero">
      <div class="hero-content">
        <p class="eyebrow"><span class="live-dot"></span> 你的私人影视空间</p>
        <h1>好故事，<br /><span>值得被记住。</span></h1>
        <p class="hero-copy">收藏你喜欢的电影与剧集，记录每一次观看。</p>
        <div class="hero-actions">
          <button id="hero-search" class="button button-primary"><span>⌕</span> 搜索一部作品</button>
          <a href="#library" class="button button-quiet">查看我的收藏 <span>→</span></a>
        </div>
        <div class="hero-stats">
          <div><strong id="stat-total">0</strong><span>已收藏</span></div><i></i>
          <div><strong id="stat-watching">0</strong><span>正在看</span></div><i></i>
          <div><strong id="stat-finished">0</strong><span>已看完</span></div>
        </div>
      </div>
      <div class="hero-art" aria-hidden="true">
        <div class="art-glow"></div>
        <div class="art-poster art-poster-back"><span>THE<br />NIGHT</span></div>
        <div class="art-poster art-poster-mid"><span>未知<br />旅程</span></div>
        <div class="art-poster art-poster-front"><span>STORIES<br /><small>TO KEEP</small></span></div>
        <div class="art-caption"><span class="caption-line"></span> 每一段故事，都有它的位置</div>
      </div>
    </section>
    <section class="content-section">
      <div class="section-heading">
        <div><p class="eyebrow">从这里开始</p><h2 id="results-title">正在流行</h2></div>
        <div class="section-controls">
          <div class="segmented" id="discovery-tabs" aria-label="影视类别">
            <button class="selected" data-type="all">全部</button>
            <button data-type="movie">电影</button>
            <button data-type="tv">剧集</button>
          </div>
        </div>
      </div>
      <div id="results-grid" class="poster-grid" aria-live="polite"></div>
      <div id="empty-results" class="empty-state hidden">
        <span class="empty-icon">⌕</span><h3>没有找到作品</h3><p>试试其他片名，或切换电影 / 剧集。</p>
      </div>
      <div id="loading" class="loading-state hidden"><span class="spinner"></span> 正在寻找好故事…</div>
    </section>`;

  const grid = root.querySelector("#results-grid");
  const loading = root.querySelector("#loading");
  const empty = root.querySelector("#empty-results");
  const searchInput = document.querySelector("#search-input");
  let type = "all";
  let query = "";

  async function load() {
    query = "";
    await fetchResults({ operation: "trending", type }, "正在流行");
  }

  async function search(value) {
    query = value.trim();
    if (!query) return load();
    await fetchResults({ operation: "search", type, query }, `“${query}” 的搜索结果`);
  }

  async function fetchResults(params, heading) {
    loading.classList.remove("hidden");
    empty.classList.add("hidden");
    try {
      const [data, entries] = await Promise.all([requestTmdb(params), getEntries()]);
      const savedKeys = new Set(entries.map((entry) => entry.key));
      const items = (data.results || []).filter((item) => item.media_type !== "person");
      grid.innerHTML = items.map((item) => {
        const itemType = type === "all" ? item.media_type || "movie" : type;
        const key = `${itemType}:${item.id}`;
        return posterCard(item, { type: itemType, saved: savedKeys.has(key) });
      }).join("");
      empty.classList.toggle("hidden", items.length > 0);
      root.querySelector("#results-title").textContent = heading;
      await updateStats(entries);
    } catch (error) {
      grid.innerHTML = `<div class="inline-error">${escapeHtml(error.message)}</div>`;
    } finally {
      loading.classList.add("hidden");
    }
  }

  async function updateStats(entries) {
    root.querySelector("#stat-total").textContent = entries.length;
    root.querySelector("#stat-watching").textContent =
      entries.filter((entry) => entry.status === "watching").length;
    root.querySelector("#stat-finished").textContent =
      entries.filter((entry) => entry.status === "completed").length;
  }

  root.querySelector("#hero-search").addEventListener("click", () => searchInput.focus());
  root.querySelector("#discovery-tabs").addEventListener("click", async (event) => {
    const button = event.target.closest("[data-type]");
    if (!button) return;
    type = button.dataset.type;
    root.querySelectorAll("#discovery-tabs button").forEach((tab) =>
      tab.classList.toggle("selected", tab === button));
    if (query) await search(query);
    else await load();
  });
  grid.addEventListener("click", (event) => {
    const card = event.target.closest("[data-open]");
    if (card) onOpen(card.dataset.open);
  });

  return {
    load,
    search,
    refreshStats: async () => updateStats(await getEntries()),
  };
}
