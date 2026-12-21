# 心语树洞 · 班级学期记忆

一个无需构建工具的手机优先静态网站，可发布到 GitHub Pages。默认在浏览器 `localStorage` 中运行演示模式；填写 Supabase 配置后，可切换为在线数据库模式。

## 项目结构

```text
classroom-treehole/
├── index.html       # 页面结构与表单
├── styles.css       # 响应式暖色主题
├── app.js           # 投稿、筛选、录音、后台、导出、存储逻辑
├── supabase.sql     # 数据表与 RLS 策略
└── README.md        # 部署和配置说明
```

## 本地预览

可以直接打开 `index.html` 体验。麦克风录音通常要求安全上下文（HTTPS 或 localhost），本地可用任意静态文件服务器预览，例如：

```bash
python3 -m http.server 8000
```

浏览器打开 `http://localhost:8000/classroom-treehole/`（如果服务从项目目录启动，则打开 `http://localhost:8000/`）。

演示后台默认密码是 `treehole2026`，可在 `app.js` 的 `CONFIG.demoPassword` 修改。演示记录仅存在当前浏览器；清理浏览器站点数据会删除它们。

## Supabase 在线模式

1. 在 Supabase 创建项目，在 SQL Editor 中运行本项目的 `supabase.sql`。
2. 在 Supabase Auth 中创建心理委员账户。由项目管理员通过可信任的 Dashboard 或服务端，将该账户的 **`app_metadata.role`** 设为 `counselor`。不要允许普通用户自行设置此字段。
3. 在 `app.js` 的 `CONFIG` 中填写项目 URL 和 anon/public key：

   ```js
   const CONFIG = {
     supabaseUrl: "https://YOUR_PROJECT_ID.supabase.co",
     supabaseAnonKey: "YOUR_SUPABASE_ANON_KEY",
     demoPassword: "仅本地演示使用"
   };
   ```

4. 将文件部署到 HTTPS 页面。公众可提交投稿、查看明确允许公开的来信；心理委员须用其 Supabase Auth 账户登录后台，才能查看私密投稿并删除来信。

Supabase anon key 是可公开的前端 key，数据保护依赖数据库 RLS，不是隐藏 key。公开页面通过 `public_entries` 只读视图读取公开记录，并在数据库层隐藏未获公开授权的姓名；私密记录只可由已授权心理委员账户读取。SQL 限制字段长度、标签和权限；前端另做隐私提示、敏感信息关键词提醒。前端关键词检查不是内容审核或隐私保障。

### 音频说明

上传和浏览器录音均限制在 2 MB，投稿将音频作为 base64 存入记录。适合小规模演示；它会增加数据库体积和带宽，正式长期使用应迁移到 Supabase Storage，设置私有对象策略、大小限制和过期签名链接，并根据公开/私密来信分别授权。不要把私密语音放在公开 bucket。

## GitHub Pages 部署

1. 在 GitHub 新建仓库，将本目录中的文件上传到仓库根目录（或一个子目录）。
2. 打开仓库 **Settings → Pages**。
3. 在 **Build and deployment** 选择 **Deploy from a branch**，分支选 `main`，目录选 `/ (root)`，然后保存。
4. 等待 Pages 部署完成，通过页面给出的 `https://<账号>.github.io/<仓库名>/` 地址访问。
5. 若部署在仓库子路径，页面脚本使用相对路径，无需改动。Supabase 模式请确保站点已启用 HTTPS。

## 隐私与使用边界

- 公开墙只显示投稿者明确允许公开的内容；实名内容只有在选择实名署名并勾选“公开显示我的名字”时才显示名字。
- 默认可见范围是“仅心理委员可见”。静态演示模式的前端密码**不是安全认证**，数据保存在同一浏览器内，任何能访问该浏览器的人都可能查看或修改。不可用于真实的私密心理记录。
- 正式使用时必须配置 Supabase Auth、正确的 `app_metadata` 和 RLS；只允许可信的心理委员账户访问私密投稿。上线前应由学校/监护人确认数据收集、保存期限、访问人员和删除流程，并遵守适用的隐私与未成年人保护要求。
- 本网站仅用于班级心理健康互助，非专业心理咨询；如遇紧急情况请联系学校心理中心或拨打心理援助热线 **12356**（服务时间与覆盖情况以当地为准）。如有紧急危险，请联系当地紧急服务及可信任的成年人。
