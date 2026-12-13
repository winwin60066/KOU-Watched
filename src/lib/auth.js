import { getSupabaseSettings, supabaseRequest } from "./supabase.js";

const sessionKey = "kou-watched-auth-session";
const listeners = new Set();
let session = null;
let refreshTimer;

function readStoredSession() {
  try {
    return JSON.parse(localStorage.getItem(sessionKey) || "null");
  } catch {
    return null;
  }
}

function notify() {
  for (const listener of listeners) listener(session);
}

function persistSession(value) {
  session = value;
  if (value) localStorage.setItem(sessionKey, JSON.stringify(value));
  else localStorage.removeItem(sessionKey);
  scheduleRefresh();
  notify();
}

function scheduleRefresh() {
  clearTimeout(refreshTimer);
  if (!session?.expires_at) return;
  const delay = Math.max(session.expires_at * 1000 - Date.now() - 60_000, 1000);
  refreshTimer = setTimeout(() => refreshSession().catch(() => signOut()), delay);
}

function applyAuthResponse(result) {
  if (!result?.access_token || !result?.refresh_token || !result?.user) return null;
  const expiresAt = result.expires_at || Math.floor(Date.now() / 1000) + (result.expires_in || 3600);
  const next = {
    access_token: result.access_token,
    refresh_token: result.refresh_token,
    expires_at: expiresAt,
    user: result.user,
  };
  persistSession(next);
  return next;
}

async function authRequest(path, body) {
  const settings = await getSupabaseSettings();
  if (!settings) {
    throw new Error("尚未配置 Supabase。请按 README 设置 SUPABASE_URL 和 SUPABASE_ANON_KEY。");
  }
  const response = await fetch(`${settings.url}/auth/v1/${path}`, {
    method: "POST",
    headers: {
      apikey: settings.anonKey,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(body),
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(result.msg || result.message || result.error_description || result.error || "认证请求失败。");
  }
  return result;
}

async function refreshSession() {
  if (!session?.refresh_token) return null;
  const result = await authRequest("token?grant_type=refresh_token", {
    refresh_token: session.refresh_token,
  });
  return applyAuthResponse(result);
}

export async function initializeAuth() {
  const settings = await getSupabaseSettings();
  session = readStoredSession();
  let authError = "";
  if (session?.expires_at && session.expires_at * 1000 <= Date.now() + 60_000) {
    try {
      await refreshSession();
    } catch (error) {
      persistSession(null);
      authError = `登录状态已过期：${error.message}`;
    }
  } else {
    scheduleRefresh();
  }

  const hash = new URLSearchParams(location.hash.slice(1));
  if (hash.has("access_token") && hash.has("refresh_token")) {
    history.replaceState(null, "", `${location.pathname}${location.search}#discover`);
    try {
      const accessToken = hash.get("access_token");
      const user = await supabaseRequest("/auth/v1/user", { token: accessToken });
      applyAuthResponse({
        access_token: accessToken,
        refresh_token: hash.get("refresh_token"),
        expires_in: Number(hash.get("expires_in")) || 3600,
        user,
      });
    } catch (error) {
      persistSession(null);
      authError = `邮箱确认未能完成登录：${error.message}`;
    }
  }
  return { configured: Boolean(settings), session, error: authError };
}

export function getSession() {
  return session;
}

export function isAuthenticated() {
  return Boolean(session?.access_token && session?.user?.id);
}

export function onAuthChange(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export async function signUp(email, password) {
  const redirect = encodeURIComponent(window.location.origin);
  const result = await authRequest(`signup?redirect_to=${redirect}`, {
    email,
    password,
    data: {},
  });
  const next = applyAuthResponse(result);
  return { session: next, needsEmailConfirmation: !next };
}

export async function signIn(email, password) {
  const result = await authRequest("token?grant_type=password", { email, password });
  return applyAuthResponse(result);
}

export async function signOut() {
  let requestError;
  if (session?.access_token) {
    try {
      await supabaseRequest("/auth/v1/logout", {
        method: "POST",
        token: session.access_token,
        body: {},
      });
    } catch (error) {
      requestError = error;
    }
  }
  persistSession(null);
  if (requestError) throw requestError;
}

export async function getAccessToken() {
  if (!isAuthenticated()) throw new Error("请先登录后再同步收藏。");
  if (session.expires_at * 1000 <= Date.now() + 60_000) {
    await refreshSession();
  }
  if (!isAuthenticated()) throw new Error("登录状态已过期，请重新登录。");
  return session.access_token;
}
