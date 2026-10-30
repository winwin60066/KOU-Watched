import { getTmdbLanguage } from "./i18n.js";

export async function requestTmdb(params) {
  const query = new URLSearchParams({ language: getTmdbLanguage(), ...params });
  const response = await fetch(`/api/tmdb?${query}`);
  const body = await response.json();
  if (!response.ok) {
    throw new Error(body.error || body.status_message || `请求失败 (${response.status})`);
  }
  return body;
}
