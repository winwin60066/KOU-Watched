import { getEntries } from "../lib/storage.js";
import { posterCard } from "../components/poster-card.js";

export function mountLibraryPage(root, { onOpen }) {
  root.innerHTML = `
    <section class="content-section library-section">
      <div class="section-heading">
        <div><p class="eyebrow">私人片单</p><h2>我的收藏</h2></div>
        <div class="section-controls">
          <select id="library-filter" class="filter-select" aria-label="筛选收藏">
            <option value="all">全部状态</option><option value="watchlist">想看</option>
            <option value="watching">正在看</option><option value="completed">已看完</option>
            <option value="dropped">已弃看</option>
          </select>
          <select id="library-kind" class="filter-select" aria-label="筛选类型">
            <option value="all">所有类型</option><option value="movie">电影</option><option value="tv">剧集</option>
          </select>
          <select id="library-sort" class="filter-select" aria-label="排序收藏">
            <option value="updated">最近更新</option><option value="rating">我的评分</option><option value="title">片名</option>
          </select>
        </div>
      </div>
      <div id="library-grid" class="poster-grid"></div>
      <div id="empty-library" class="empty-state hidden">
        <span class="empty-icon">＋</span><h3>你的片单还空着</h3>
        <p>去发现页面找一部喜欢的作品，开始建立自己的收藏。</p>
        <a href="#discover" class="button button-primary">去发现作品</a>
      </div>
    </section>`;

  const grid = root.querySelector("#library-grid");
  const empty = root.querySelector("#empty-library");

  async function render() {
    const entries = await getEntries();
    const status = root.querySelector("#library-filter").value;
    const kind = root.querySelector("#library-kind").value;
    const sort = root.querySelector("#library-sort").value;
    const filtered = entries.filter((entry) =>
      (status === "all" || entry.status === status) &&
      (kind === "all" || entry.type === kind));
    filtered.sort((a, b) => {
      if (sort === "rating") return (b.rating || 0) - (a.rating || 0);
      if (sort === "title") {
        const titleA = a.type === "tv" ? a.media.name : a.media.title;
        const titleB = b.type === "tv" ? b.media.name : b.media.title;
        return titleA.localeCompare(titleB, "zh");
      }
      return (b.updatedAt || 0) - (a.updatedAt || 0);
    });

    grid.innerHTML = filtered.map((entry) =>
      posterCard(entry.media, { type: entry.type, saved: entry })).join("");
    empty.classList.toggle("hidden", entries.length > 0);
    if (!filtered.length && entries.length) {
      grid.innerHTML = `<div class="inline-empty">没有符合筛选条件的作品。</div>`;
    }
    document.querySelector("#saved-count").textContent = entries.length;
  }

  root.querySelectorAll("#library-filter, #library-kind, #library-sort")
    .forEach((select) => select.addEventListener("change", render));
  grid.addEventListener("click", (event) => {
    const card = event.target.closest("[data-open]");
    if (card) onOpen(card.dataset.open);
  });

  return { render };
}
