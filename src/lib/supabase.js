let settingsPromise;

export async function getSupabaseSettings() {
  if (!settingsPromise) {
    settingsPromise = fetch("/api/config")
      .then(async (response) => {
        const settings = await response.json();
        if (!response.ok) throw new Error(settings.error || "读取云端配置失败。");
        return settings.supabase || null;
      })
      .catch((error) => {
        settingsPromise = null;
        throw error;
      });
  }
  return settingsPromise;
}

export async function supabaseRequest(path, { method = "GET", body, token, prefer } = {}) {
  const settings = await getSupabaseSettings();
  if (!settings) {
    throw new Error("尚未配置 Supabase。请按 README 设置 SUPABASE_URL 和 SUPABASE_ANON_KEY。");
  }

  const headers = {
    apikey: settings.anonKey,
    "Content-Type": "application/json",
  };
  if (token) headers.Authorization = `Bearer ${token}`;
  if (prefer) headers.Prefer = prefer;

  const response = await fetch(`${settings.url}${path}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const responseBody = await response.json().catch(() => null);
  if (!response.ok) {
    throw new Error(
      responseBody?.msg || responseBody?.message || responseBody?.error_description ||
      responseBody?.error || responseBody?.hint || `Supabase 请求失败 (${response.status})`,
    );
  }
  return responseBody;
}
