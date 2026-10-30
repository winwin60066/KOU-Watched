import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, resolve, sep } from "node:path";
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

function validType(type) {
  return type === "movie" || type === "tv" || type === "all";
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
  const params = new URLSearchParams({ language: "zh-CN" });
  let endpoint;

  if (operation === "search") {
    const query = requestUrl.searchParams.get("query")?.trim();
    if (!query) {
      sendJson(response, 400, { error: "请输入要搜索的片名。" });
      return;
    }
    if (!validType(type)) {
      sendJson(response, 400, { error: "无效的影视类型。" });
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
    endpoint = `/trending/${type}/week`;
  } else if (operation === "details") {
    const id = requestUrl.searchParams.get("id");
    if (!/^\d+$/.test(id || "") || (type !== "movie" && type !== "tv")) {
      sendJson(response, 400, { error: "无效的影视条目。" });
      return;
    }
    params.set("append_to_response", "credits");
    endpoint = `/${type}/${id}`;
  } else {
    sendJson(response, 404, { error: "不支持的 TMDB 请求。" });
    return;
  }

  const target = new URL(`https://api.themoviedb.org/3${endpoint}`);
  target.search = params.toString();
  const result = await fetch(target, {
    headers: { Authorization: `Bearer ${token}`, Accept: "application/json" },
  });
  const body = await result.json();
  sendJson(response, result.status, body);
}

async function handleRequest(request, response) {
  if (request.method !== "GET") {
    sendJson(response, 405, { error: "仅支持 GET 请求。" });
    return;
  }

  const requestUrl = new URL(request.url, "http://localhost");
  if (requestUrl.pathname === "/api/tmdb") {
    await proxyTmdb(requestUrl, response);
    return;
  }

  const pathname = requestUrl.pathname === "/" ? "/index.html" : requestUrl.pathname;
  const filePath = resolve(root, `.${decodeURIComponent(pathname)}`);
  if (!filePath.startsWith(`${root}${sep}`)) {
    sendJson(response, 403, { error: "禁止访问该路径。" });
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
const port = Number(process.env.PORT || 3000);
createServer((request, response) => {
  handleRequest(request, response).catch((error) => {
    console.error("Request failed:", error);
    if (!response.headersSent) sendJson(response, 500, { error: "服务器处理请求时出错。" });
    else response.destroy(error);
  });
}).listen(port, "127.0.0.1", () => {
  console.log(`511 is running at http://127.0.0.1:${port}`);
});
