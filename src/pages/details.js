import { deleteEntry, getEntries, saveEntry } from "../lib/storage.js";
import { requestTmdb } from "../lib/tmdb.js";
import { escapeHtml } from "../lib/text.js";
import { showToast } from "../lib/toast.js";
import { titleOf, yearOf, posterOf, keyOf, formatDate } from "../lib/media.js";

const statusNames = {
  watchlist: "想看",
  watching: "正在看",
  completed: "已看完",
  dropped: "已弃看",
};

function todayAsDateInput() {
  const date = new Date();
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

export async function openDetails(dialog, container, key, onChange) {
  const [type, id] = key.split(":");
  if (!["movie", "tv"].includes(type) || !/^\d+$/.test(id || "")) return;
  container.innerHTML = `<div class="detail-loading"><span class="spinner"></span> 正在载入作品资料…</div>`;
  dialog.showModal();
  try {
    const [media, entries] = await Promise.all([
      requestTmdb({ operation: "details", type, id }),
      getEntries(),
    ]);
    renderDetails(dialog, container, media, type, entries.find((entry) => entry.key === key), onChange);
  } catch (error) {
    container.innerHTML = `<div class="detail-error"><h2>暂时无法载入</h2><p>${escapeHtml(error.message)}</p></div>`;
  }
}

function renderDetails(dialog, container, media, type, saved, onChange) {
  const title = titleOf(media, type) || "未命名作品";
  const poster = posterOf(media, "w780");
  const cast = media.credits?.cast?.slice(0, 6).map((person) => person.name).join("、") || "暂无资料";
  const crew = media.credits?.crew || [];
  const directors = crew.filter((person) =>
    person.job === "Director" || (type === "tv" && person.job === "Series Director"))
    .map((person) => person.name).slice(0, 3).join("、") || "暂无资料";
  const writers = crew.filter((person) =>
    ["Writer", "Screenplay", "Teleplay", "Story"].includes(person.job))
    .map((person) => person.name).slice(0, 4).join("、") || "暂无资料";
  const genres = (media.genres || [])
    .map((genre) => `<span class="genre-chip">${escapeHtml(genre.name)}</span>`).join("");
  const backdrop = poster
    ? `style="background-image:linear-gradient(90deg, #17171b 7%, rgba(23,23,27,.88) 45%, rgba(23,23,27,.55)),url('${poster}')"`
    : "";
  const savedAt = saved?.savedAt || saved?.createdAt || saved?.updatedAt;

  container.innerHTML = `
    <div class="detail-backdrop" ${backdrop}>
      <div class="detail-layout">
        <div class="detail-poster">${poster
          ? `<img src="${poster}" alt="${escapeHtml(title)}海报" />`
          : `<div class="poster-placeholder"><span>511</span></div>`}</div>
        <div class="detail-info">
          <div class="detail-type">${type === "tv" ? "电视剧 / 连续剧" : "电影"} <span>·</span> ${yearOf(media, type)}</div>
          <h2>${escapeHtml(title)} <span class="original-title">${escapeHtml(media.original_title || media.original_name || "")}</span></h2>
          <div class="detail-pills"><span class="tmdb-score">★ ${media.vote_average ? Number(media.vote_average).toFixed(1) : "—"} TMDB</span>${genres}</div>
          <p class="detail-overview">${escapeHtml(media.overview || "暂时没有简介。")}</p>
          <div class="credits-grid">
            <div><span>导演</span><strong>${escapeHtml(directors)}</strong></div>
            <div><span>编剧</span><strong>${escapeHtml(writers)}</strong></div>
            <div class="cast-row"><span>演员</span><strong>${escapeHtml(cast)}</strong></div>
            ${type === "tv"
              ? `<div><span>剧集</span><strong>${media.number_of_seasons || "—"} 季 · ${media.number_of_episodes || "—"} 集</strong></div>`
              : `<div><span>片长</span><strong>${media.runtime ? `${media.runtime} 分钟` : "暂无资料"}</strong></div>`}
          </div>
        </div>
      </div>
    </div>
    <form id="collection-form" class="collection-form">
      <div class="form-heading">
        <div><p class="eyebrow">我的观影记录</p><h3>${saved ? "更新这部作品" : "加入我的片单"}</h3></div>
        ${saved ? `<span class="status-pill">${statusNames[saved.status] || "想看"}</span>` : ""}
      </div>
      ${saved ? `<div class="record-dates">
        <span>收藏于 <strong>${formatDate(savedAt) || "日期未知"}</strong></span>
        ${saved.completedDate ? `<span>看完于 <strong>${formatDate(saved.completedDate)}</strong></span>` : ""}
      </div>` : ""}
      <div class="form-grid">
        <label>观看状态<select name="status">
          ${Object.entries(statusNames).map(([value, name]) =>
            `<option value="${value}" ${(saved?.status || "watchlist") === value ? "selected" : ""}>${name}</option>`).join("")}
        </select></label>
        ${type === "tv"
          ? `<label>看到第几季<input name="season" type="number" min="0" placeholder="例如 1" value="${saved?.season || ""}" /></label>
             <label>看到第几集<input name="episode" type="number" min="0" placeholder="例如 3" value="${saved?.episode || ""}" /></label>`
          : `<label>看到第几分钟<input name="minutes" type="number" min="0" max="${media.runtime || ""}" placeholder="例如 45" value="${saved?.minutes || ""}" /></label>`}
        <label>观看日期<input name="watchedDate" type="date" value="${escapeHtml(saved?.watchedDate || "")}" /></label>
        <label>看完日期<input name="completedDate" type="date" value="${escapeHtml(saved?.completedDate || "")}" /></label>
        <label>观看平台<input name="platform" type="text" maxlength="80" placeholder="Netflix、电影院…" value="${escapeHtml(saved?.platform || "")}" /></label>
        <label class="rating-field">我的评分<select name="rating">
          <option value="">还没评分</option>
          ${[5, 4, 3, 2, 1].map((rating) =>
            `<option value="${rating}" ${Number(saved?.rating) === rating ? "selected" : ""}>${"★".repeat(rating)}${"☆".repeat(5 - rating)}　${rating} 星</option>`).join("")}
        </select></label>
      </div>
      <div class="form-actions">
        ${saved ? `<button type="button" class="remove-button" id="remove-entry">移出收藏</button>` : ""}
        <button type="submit" class="button button-primary save-button">${saved ? "保存记录" : "＋ 加入我的收藏"}</button>
      </div>
    </form>`;

  const form = container.querySelector("#collection-form");
  const statusInput = form.querySelector('[name="status"]');
  const completedDateInput = form.querySelector('[name="completedDate"]');
  let previousStatus = statusInput.value;
  statusInput.addEventListener("change", () => {
    if (statusInput.value === "completed" && previousStatus !== "completed") {
      completedDateInput.value = todayAsDateInput();
    }
    previousStatus = statusInput.value;
  });

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    const formData = new FormData(event.currentTarget);
    const value = (name) => String(formData.get(name) || "").trim();
    const entry = {
      key: keyOf(media, type),
      type,
      media,
      savedAt: saved?.savedAt || saved?.createdAt || saved?.updatedAt || Date.now(),
      status: value("status"),
      season: Number(value("season")) || 0,
      episode: Number(value("episode")) || 0,
      minutes: Number(value("minutes")) || 0,
      watchedDate: value("watchedDate"),
      completedDate: value("completedDate"),
      platform: value("platform"),
      rating: Number(value("rating")) || 0,
      updatedAt: Date.now(),
    };
    try {
      await saveEntry(entry);
      showToast("已保存到你的私人片单");
      renderDetails(dialog, container, media, type, entry, onChange);
      await onChange();
    } catch (error) {
      showToast(`保存失败：${error.message}`);
    }
  });

  container.querySelector("#remove-entry")?.addEventListener("click", async () => {
    try {
      await deleteEntry(keyOf(media, type));
      showToast("已从收藏中移除");
      dialog.close();
      await onChange();
    } catch (error) {
      showToast(`移除失败：${error.message}`);
    }
  });
}
