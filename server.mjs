import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, isAbsolute, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(fileURLToPath(new URL(".", import.meta.url)));
const mimeTypes = {
  ".css": "text/css; charset=utf-8",
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
};

async function loadEnvironment() {
  try {
    const contents = await readFile(resolve(root, ".env"), "utf8");
    for (const line of contents.split(/\r?\n/)) {
      const match = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/);
      if (match && process.env[match[1]] === undefined) {
        process.env[match[1]] = match[2].replace(/^(['"])(.*)\1$/, "$2");
      }
    }
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
  }
}

function sendJson(response, status, body) {
  response.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
  });
  response.end(JSON.stringify(body));
}

function sendPublicConfig(response) {
  const url = process.env.SUPABASE_URL?.trim();
  const anonKey = process.env.SUPABASE_ANON_KEY?.trim();
  let supabase = null;
  const isPublicKey = anonKey?.startsWith("sb_publishable_") ||
    (() => {
      const payload = anonKey?.split(".")[1];
      if (!payload) return false;
      try {
        return JSON.parse(Buffer.from(payload, "base64url").toString("utf8")).role === "anon";
      } catch {
        return false;
      }
    })();
  if (url && anonKey && isPublicKey) {
    try {
      const parsed = new URL(url);
      if (parsed.protocol === "https:" || parsed.hostname === "localhost" || parsed.hostname === "127.0.0.1") {
        supabase = { url: parsed.origin, anonKey };
      }
    } catch {
      supabase = null;
    }
  }
  sendJson(response, 200, { supabase });
}

function validType(type) {
  return type === "movie" || type === "tv" || type === "all" || type === "anime";
}

function validLanguage(language) {
  return language === "en-US" || language === "zh-CN";
}

function validFilters(requestUrl) {
  const filters = {};
  const query = requestUrl.searchParams.get("query")?.trim();
  const year = requestUrl.searchParams.get("year");
  const country = requestUrl.searchParams.get("country");
  const provider = requestUrl.searchParams.get("provider");
  const watchRegion = requestUrl.searchParams.get("watch_region");
  const originalLanguage = requestUrl.searchParams.get("original_language");
  const genres = requestUrl.searchParams.get("genres");
  const minRating = requestUrl.searchParams.get("min_rating");

  if (query) {
    if (query.length > 100) return null;
    filters.query = query;
  }
  if (year) {
    if (!/^\d{4}$/.test(year) || Number(year) < 1870 || Number(year) > new Date().getFullYear() + 10) return null;
    filters.year = year;
  }
  if (country) {
    if (!/^[A-Z]{2}$/.test(country)) return null;
    filters.country = country;
  }
  if (provider) {
    if (!/^\d+(,\d+)*$/.test(provider)) return null;
    filters.provider = provider;
  }
  if (watchRegion) {
    if (!/^[A-Z]{2}$/.test(watchRegion)) return null;
    filters.watchRegion = watchRegion;
  }
  if (originalLanguage) {
    if (!/^[a-z]{2,3}$/.test(originalLanguage)) return null;
    filters.originalLanguage = originalLanguage;
  }
  if (genres) {
    if (!/^\d+(,\d+)*$/.test(genres)) return null;
    filters.genres = genres;
  }
  if (minRating) {
    if (!/^(?:\d+(?:\.\d{1})?)$/.test(minRating) || Number(minRating) < 0 || Number(minRating) > 10) return null;
    filters.minRating = minRating;
  }
  return filters;
}

async function fetchTmdb(endpoint, params, token) {
  const target = new URL(`https://api.themoviedb.org/3${endpoint}`);
  target.search = params.toString();
  const result = await fetch(target, {
    headers: { Authorization: `Bearer ${token}`, Accept: "application/json" },
  });
  const body = await result.json();
  return { status: result.status, body };
}

function includeAnimationGenre(genres) {
  if (!genres) return "16";
  const list = genres.split(",");
  return list.includes("16") ? genres : `${genres},16`;
}

function buildDiscoverParams(type, filters, language, anime = false) {
  const params = new URLSearchParams({ language, sort_by: "popularity.desc", page: "1" });
  if (filters.query) params.set("with_text_query", filters.query);
  if (filters.year) {
    params.set(type === "tv" ? "first_air_date_year" : "primary_release_year", filters.year);
  }
  if (filters.country) params.set("with_origin_country", filters.country);
  if (filters.provider) {
    params.set("with_watch_providers", filters.provider);
    params.set("watch_region", filters.watchRegion || "MY");
  }
  if (filters.originalLanguage) params.set("with_original_language", filters.originalLanguage);
  const genres = anime ? includeAnimationGenre(filters.genres) : filters.genres;
  if (genres) params.set("with_genres", genres);
  if (filters.minRating) params.set("vote_average.gte", filters.minRating);
  return params;
}

const animationGenreId = 16;

function isAnimeResult(item) {
  return (item.genre_ids || []).includes(animationGenreId);
}

async function mergeDiscoverMedia(mediaTypes, filters, language, anime, token) {
  const results = await Promise.all(mediaTypes.map(async (mediaType) => {
    const discoverParams = buildDiscoverParams(mediaType, filters, language, anime);
    const result = await fetchTmdb(`/discover/${mediaType}`, discoverParams, token);
    return { ...result, mediaType };
  }));
  const failed = results.find((result) => result.status < 200 || result.status >= 300);
  if (failed) return { failed };
  const merged = results.flatMap((result) =>
    (result.body.results || []).map((item) => ({ ...item, media_type: result.mediaType })))
    .sort((a, b) => (b.popularity || 0) - (a.popularity || 0))
    .slice(0, 40);
  return { body: { results: merged, page: 1 } };
}

async function proxyTmdb(requestUrl, response) {
  const token = process.env.TMDB_READ_ACCESS_TOKEN;
  if (!token || token === "your_tmdb_read_access_token") {
    sendJson(response, 503, {
      error: "尚未配置 TMDB Read Access Token。请复制 .env.example 为 .env 并填入令牌。",
    });
    return;
  }

  const operation = requestUrl.searchParams.get("operation");
  const type = requestUrl.searchParams.get("type") || "all";
  const requestedLanguage = requestUrl.searchParams.get("language") || "zh-CN";
  if (!validLanguage(requestedLanguage)) {
    sendJson(response, 400, { error: "无效的界面语言。" });
    return;
  }
  const params = new URLSearchParams({ language: requestedLanguage });
  let endpoint;

  if (operation === "genres") {
    if (type !== "movie" && type !== "tv" && type !== "anime") {
      sendJson(response, 400, { error: "请选择电影、剧集或动漫以获取类型列表。" });
      return;
    }
    endpoint = `/genre/${type === "anime" ? "tv" : type}/list`;
  } else if (operation === "discover") {
    if (type !== "movie" && type !== "tv" && type !== "all" && type !== "anime") {
      sendJson(response, 400, { error: "无效的影视类型。" });
      return;
    }
    const filters = validFilters(requestUrl);
    if (!filters) {
      sendJson(response, 400, { error: "筛选条件无效。" });
      return;
    }
    if (type === "all" || type === "anime") {
      const anime = type === "anime";
      const merged = await mergeDiscoverMedia(["movie", "tv"], filters, requestedLanguage, anime, token);
      if (merged.failed) {
        sendJson(response, merged.failed.status, merged.failed.body);
        return;
      }
      sendJson(response, 200, merged.body);
      return;
    }
    endpoint = `/discover/${type}`;
    const discoverParams = buildDiscoverParams(type, filters, requestedLanguage);
    const result = await fetchTmdb(endpoint, discoverParams, token);
    sendJson(response, result.status, result.body);
    return;
  } else if (operation === "search") {
    const query = requestUrl.searchParams.get("query")?.trim();
    if (!query) {
      sendJson(response, 400, { error: "请输入要搜索的片名。" });
      return;
    }
    if (type !== "person" && !validType(type)) {
      sendJson(response, 400, { error: "无效的影视类型。" });
      return;
    }
    if (type === "anime") {
      const searchParams = new URLSearchParams({
        language: requestedLanguage,
        query,
        include_adult: "false",
      });
      const result = await fetchTmdb("/search/multi", searchParams, token);
      if (result.status >= 200 && result.status < 300) {
        result.body.results = (result.body.results || []).filter((item) =>
          (item.media_type === "movie" || item.media_type === "tv") && isAnimeResult(item));
      }
      sendJson(response, result.status, result.body);
      return;
    }
    params.set("query", query);
    params.set("include_adult", "false");
    endpoint = `/search/${type === "all" ? "multi" : type}`;
  } else if (operation === "trending") {
    if (!validType(type)) {
      sendJson(response, 400, { error: "无效的影视类型。" });
      return;
    }
    if (type === "anime") {
      const merged = await mergeDiscoverMedia(["movie", "tv"], {}, requestedLanguage, true, token);
      if (merged.failed) {
        sendJson(response, merged.failed.status, merged.failed.body);
        return;
      }
      sendJson(response, 200, merged.body);
      return;
    }
    endpoint = `/trending/${type}/week`;
  } else if (operation === "person") {
    const id = requestUrl.searchParams.get("id");
    if (!/^\d+$/.test(id || "")) {
      sendJson(response, 400, { error: "无效的演员条目。" });
      return;
    }
    params.set("append_to_response", "combined_credits");
    endpoint = `/person/${id}`;
  } else if (operation === "details") {
    const id = requestUrl.searchParams.get("id");
    if (!/^\d+$/.test(id || "") || (type !== "movie" && type !== "tv")) {
      sendJson(response, 400, { error: "无效的影视条目。" });
      return;
    }
    params.set("append_to_response", "credits");
    endpoint = `/${type}/${id}`;
  } else if (operation === "media") {
    const id = requestUrl.searchParams.get("id");
    if (!/^\d+$/.test(id || "") || (type !== "movie" && type !== "tv")) {
      sendJson(response, 400, { error: "无效的影视条目。" });
      return;
    }
    endpoint = `/${type}/${id}`;
  } else {
    sendJson(response, 404, { error: "不支持的 TMDB 请求。" });
    return;
  }

  const result = await fetchTmdb(endpoint, params, token);
  if (result.status >= 200 && result.status < 300 && operation === "details" && type === "tv") {
    const id = requestUrl.searchParams.get("id");
    const aggregateParams = new URLSearchParams({ language: requestedLanguage });
    const aggregate = await fetchTmdb(`/tv/${id}/aggregate_credits`, aggregateParams, token);
    if (aggregate.status < 200 || aggregate.status >= 300) {
      sendJson(response, aggregate.status, aggregate.body);
      return;
    }

    const cast = result.body.credits?.cast || [];
    const castKeys = new Set(cast.map((person) =>
      person.id != null ? `id:${person.id}` : `name:${person.name}`));
    for (const person of aggregate.body.cast || []) {
      const key = person.id != null ? `id:${person.id}` : `name:${person.name}`;
      if (!castKeys.has(key)) {
        cast.push(person);
        castKeys.add(key);
      }
    }
    result.body.credits = { ...result.body.credits, cast };
  }
  sendJson(response, result.status, result.body);
}

export async function handleRequest(request, response) {
  if (request.method !== "GET") {
    sendJson(response, 405, { error: "仅支持 GET 请求。" });
    return;
  }

  const requestUrl = new URL(request.url, "http://localhost");
  if (requestUrl.pathname === "/api/config") {
    sendPublicConfig(response);
    return;
  }
  if (requestUrl.pathname === "/api/tmdb") {
    await proxyTmdb(requestUrl, response);
    return;
  }

  const pathname = requestUrl.pathname === "/" ? "/index.html" : requestUrl.pathname;
  const filePath = resolve(root, `.${decodeURIComponent(pathname)}`);
  const relativePath = relative(root, filePath);
  if (relativePath === ".." || relativePath.startsWith(`..${sep}`) || isAbsolute(relativePath)) {
    sendJson(response, 403, { error: "禁止访问该路径。" });
    return;
  }
  if (relativePath !== "index.html" && !relativePath.startsWith(`src${sep}`)) {
    sendJson(response, 404, { error: "找不到页面。" });
    return;
  }

  try {
    const contents = await readFile(filePath);
    response.writeHead(200, {
      "Content-Type": mimeTypes[extname(filePath)] || "application/octet-stream",
      "X-Content-Type-Options": "nosniff",
    });
    response.end(contents);
  } catch (error) {
    if (error.code === "ENOENT" || error.code === "EISDIR") {
      sendJson(response, 404, { error: "找不到页面。" });
      return;
    }
    throw error;
  }
}

await loadEnvironment();

// 本地开发时才启动 HTTP 服务器；在 Vercel 上由 api/[...path].js 调用 handleRequest。
const isDirectRun = process.argv[1] &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isDirectRun) {
  const port = Number(process.env.PORT || 3000);
  const host = process.env.HOST || "0.0.0.0";
  createServer((request, response) => {
    handleRequest(request, response).catch((error) => {
      console.error("Request failed:", error);
      if (!response.headersSent) sendJson(response, 500, { error: "服务器处理请求时出错。" });
      else response.destroy(error);
    });
  }).listen(port, host, () => {
    console.log(`KOU-Watched is running at http://127.0.0.1:${port}`);
  });
}
