import { formatDate, keyOf, posterOf, titleOf, tmdbTypeOf, yearOf } from "../lib/media.js";
import { escapeHtml } from "../lib/text.js";
import { t } from "../lib/i18n.js";

export function posterCard(item, { type = item.media_type, saved = false } = {}) {
  const title = titleOf(item, type) || t("untitled");
  const poster = posterOf(item);
  const posterContent = poster
    ? `<img src="${poster}" alt="${escapeHtml(title)} poster" loading="lazy" />`
    : `<div class="poster-placeholder"><span>K</span><small>${escapeHtml(title)}</small></div>`;
  const progress = saved?.status === "watching"
    ? `<span class="card-progress">${tmdbTypeOf(item, type) === "tv"
      ? t("watchingEpisodes", { value: saved.episode || 0 })
      : t("watchingMinutes", { value: saved.minutes || 0 })}</span>`
    : "";
  const ownRating = saved?.rating
    ? `<span class="own-rating">★ ${saved.rating}</span>`
    : "";
  const savedAt = saved && typeof saved === "object"
    ? formatDate(saved.savedAt || saved.createdAt || saved.updatedAt)
    : "";
  const watchedAt = saved && typeof saved === "object" ? formatDate(saved.completedDate) : "";
  const dates = savedAt || watchedAt
    ? `<span class="card-dates">${savedAt ? `${t("favoriteDate")} ${savedAt}` : ""}${watchedAt ? `<span>${t("finishedDate")} ${watchedAt}</span>` : ""}</span>`
    : "";

  return `<button class="poster-card" data-open="${escapeHtml(keyOf(item, type))}" aria-label="${escapeHtml(title)}">
    <span class="poster-wrap">${posterContent}
      <span class="poster-overlay"><span class="quick-open">${t("viewDetails")} <b>↗</b></span></span>
      ${saved ? `<span class="saved-mark">✓ ${t("saved")}</span>` : ""}
      ${progress}
    </span>
    <span class="card-meta"><span class="card-title">${escapeHtml(title)}</span>
      <span class="card-subtitle">${yearOf(item, type)} <i>·</i> ${t(type === "tv" ? "tv" : type === "anime" ? "anime" : "movie")} ${ownRating}</span>
      ${dates}
    </span>
    <span class="card-score">★ ${item.vote_average ? Number(item.vote_average).toFixed(1) : "—"}</span>
  </button>`;
}
