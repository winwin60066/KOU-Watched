import { handleRequest } from "../server.mjs";

// Vercel 会把 /api/* 的请求交给这个函数，并复用 server.mjs 里的路由逻辑。
export default async function handler(request, response) {
  try {
    await handleRequest(request, response);
  } catch (error) {
    console.error("Request failed:", error);
    if (!response.headersSent) {
      response.statusCode = 500;
      response.setHeader("Content-Type", "application/json; charset=utf-8");
      response.end(JSON.stringify({ error: "服务器处理请求时出错。" }));
    } else {
      response.destroy(error);
    }
  }
}
