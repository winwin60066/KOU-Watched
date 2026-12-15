import { getLanguage, t } from "./i18n.js";

const imageBase = "https://image.tmdb.org/t/p/";

export function tmdbTypeOf(item, type = item.media_type) {
  if (type !== "anime") return type;
  return item?.media_type === "movie" ? "movie" : "tv";
}

export function titleOf(item, type = item.media_type) {
  return tmdbTypeOf(item, type) === "tv" ? item.name : item.title;
}

export function yearOf(item, type = item.media_type) {
  const date = tmdbTypeOf(item, type) === "tv" ? item.first_air_date : item.release_date;
  return date ? date.slice(0, 4) : t("yearUnknown");
}

export function posterOf(item, size = "w500") {
  return item.poster_path ? `${imageBase}${size}${item.poster_path}` : "";
}

export function keyOf(item, type = item.media_type) {
  if (type === "anime") return `anime:${tmdbTypeOf(item, type)}:${item.id}`;
  return `${type}:${item.id}`;
}

export function formatDate(value) {
  if (!value) return "";
  let date;
  if (typeof value === "number") {
    date = new Date(value);
  } else if (/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    const [year, month, day] = value.split("-").map(Number);
    date = new Date(year, month - 1, day);
  } else {
    date = new Date(value);
  }
  if (Number.isNaN(date.getTime())) return "";
  return new Intl.DateTimeFormat(getLanguage() === "en" ? "en-US" : "zh-CN", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(date);
}
