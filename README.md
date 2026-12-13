# KOU-Watched

KOU-Watched 是影视发现与个人收藏网站。影视资料使用 TMDB API；访客数据保存在当前浏览器，登录后的收藏、评分和观看进度同步到 Supabase。

## 项目结构

- `src/pages/`：发现页、收藏页、影视详情与观看记录。
- `src/components/`：可复用的海报卡片。
- `src/lib/`：TMDB 请求、本地数据库、作品资料格式化和界面提示。
- `src/main.js`：页面导航与应用入口。

## 注册、登录与跨设备同步

注册/登录使用 Supabase Auth，收藏保存在 Supabase Postgres。每个用户的收藏通过行级安全策略隔离；只有当前登录用户能读取和修改自己的记录。访客仍可在当前浏览器本地使用，登录后可选择迁移本地收藏到云端。

1. 在 [Supabase](https://supabase.com/) 创建项目。
2. 打开 **Project Settings → API**，复制 **Project URL** 和 **anon/public key**。只使用公开的 anon key；绝不能把 `service_role` key 放入网站或 `.env`。
3. 在 Supabase 的 **SQL Editor** 执行 [`supabase/schema.sql`](./supabase/schema.sql)，创建收藏表和 RLS 策略。
4. 在 `.env` 添加 `SUPABASE_URL` 和 `SUPABASE_ANON_KEY`，然后重启 `npm start`。
5. 在 **Authentication → URL Configuration** 设置 Site URL 为本地地址（例如 `http://localhost:3000`），并将该地址加入 Redirect URLs。正式部署时改成网站的 HTTPS 域名。
6. 注册时若启用了邮箱确认，请先完成确认邮件，再返回网站登录。

部署到互联网后，朋友可分别注册自己的账号，彼此看不到对方的私人收藏。正式部署须使用 HTTPS，并在托管平台的环境变量中配置 TMDB token、Supabase URL 和 anon key；不要公开分享 `.env`。当前版本不提供朋友之间共享/共同编辑片单。

## 部署到 Vercel

项目是静态页面 + `api/[...path].js` 这个 serverless 函数，`server.mjs` 只在本地启动 HTTP 服务器。

1. 把代码推送到 GitHub，在 [Vercel](https://vercel.com/new) 导入该仓库。
2. **Application Preset** 选 **Other**；Root Directory 保持 `./`；Build Command、Output Directory 都留空（不要 override）。
3. 在 **Environment Variables** 添加 `TMDB_READ_ACCESS_TOKEN`、`SUPABASE_URL`、`SUPABASE_ANON_KEY`（不要添加 `PORT`、`HOST`）。`.env` 不会上传，必须在 Vercel 后台单独配置。
4. 部署完成后，把 Vercel 域名（例如 `https://511.vercel.app`）加入 Supabase **Authentication → URL Configuration** 的 Site URL 和 Redirect URLs。
5. 之后每次 `git push` 到默认分支都会自动重新部署；也可以在 Vercel 项目中手动 Redeploy。

本地想模拟 Vercel 环境时，可运行 `npx vercel dev`。

## 开始使用

1. 在 TMDB 账号的 API 设置页申请并取得 API Read Access Token。
2. 将 `.env.example` 复制为 `.env`（如果 `.env` 已存在，不要覆盖；只补上缺少的配置项）。
3. 在 `.env` 填入 TMDB token；要启用账号同步，还需按上方说明添加 Supabase URL 和 anon key。
4. 运行 `npm start`，打开 `http://localhost:3000`。

`.env` 已被 Git 忽略，不要提交或分享它。此前若曾把 token 发到聊天、截图或公开页面，请先在 TMDB 撤销并重新生成。

## 当前功能

- 浏览热门电影和剧集，按片名搜索。
- 中英文界面与 TMDB 资料语言切换；英文模式可直接用英文片名搜索，个人收藏中的非英文片名也会按需载入英文标题。
- 侧边网站菜单目前只列出影视收藏网站，可收起并重新打开；发现和我的收藏通过影视网站内的导航切换。页面缩放支持设备自动适配或 80%–120% 手动调整。
- 按年份、原产国家、原始语言、类型筛选发现结果，也可按 TMDB 串流平台和可用地区筛选（平台可用性以 TMDB 数据为准）。
- 查看简介、年份、类型、演员、导演、编剧和片长/剧集数。
- 查看演员头像和完整演员名单；点击或长按演员姓名可复制。
- 收藏作品，记录收藏日期、看完日期、想看/正在看/已看完/已弃看、评分、观看日期、平台、电影分钟数或剧集季数与集数。
- 按类型和观看状态筛选个人收藏。
- 收藏页提供收藏总数、正在看和已看完数量及占比分析。
- 未登录时收藏只保存在当前浏览器；登录后记录保存在 Supabase 并跨设备同步。清理浏览器数据会移除未迁移的访客收藏。

## TMDB 资料与图片

本产品使用 TMDB API，但并未获得 TMDB 认可或认证。TMDB 资料和图片受其 API 使用条款约束；若公开部署或用于商业用途，请先确认适用的许可和署名要求。
