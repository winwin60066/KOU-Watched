import { formatDate, keyOf, posterOf, titleOf, yearOf } from "../lib/media.js";
import { escapeHtml } from "../lib/text.js";

export function posterCard(item, { type = item.media_type, saved = false } = {}) {
  const title = titleOf(item, type) || "未命名作品";
  const poster = posterOf(item);
  const posterContent = poster
    ? `<img src="${poster}" alt="${escapeHtml(title)}海报" loading="lazy" />`
    : `<div class="poster-placeholder"><span>511</span><small>${escapeHtml(title)}</small></div>`;
  const progress = saved?.status === "watching"
    ? `<span class="card-progress">${type === "tv" ? `看到第 ${saved.episode || 0} 集` : `${saved.minutes || 0} 分钟`}</span>`
    : "";
  const ownRating = saved?.rating
    ? `<span class="own-rating">★ ${saved.rating}</span>`
    : "";
  const savedAt = saved && typeof saved === "object"
    ? formatDate(saved.savedAt || saved.createdAt || saved.updatedAt)
    : "";
  const watchedAt = saved && typeof saved === "object" ? formatDate(saved.completedDate) : "";
  const dates = savedAt || watchedAt
    ? `<span class="card-dates">${savedAt ? `收藏 ${savedAt}` : ""}${watchedAt ? `<span>看完 ${watchedAt}</span>` : ""}</span>`
    : "";

  return `<button class="poster-card" data-open="${escapeHtml(keyOf(item, type))}" aria-label="查看 ${escapeHtml(title)}">
    <span class="poster-wrap">${posterContent}
      <span class="poster-overlay"><span class="quick-open">查看详情 <b>↗</b></span></span>
      ${saved ? `<span class="saved-mark">✓ 已收藏</span>` : ""}
      ${progress}
    </span>
    <span class="card-meta"><span class="card-title">${escapeHtml(title)}</span>
      <span class="card-subtitle">${yearOf(item, type)} <i>·</i> ${type === "tv" ? "剧集" : "电影"} ${ownRating}</span>
      ${dates}
    </span>
    <span class="card-score">★ ${item.vote_average ? Number(item.vote_average).toFixed(1) : "—"}</span>
  </button>`;
}
