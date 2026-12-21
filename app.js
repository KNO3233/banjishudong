(() => {
  "use strict";

  const CONFIG = {
    // Leave empty for localStorage demo mode. For production, configure Supabase and use Auth/RLS.
    supabaseUrl: "https://xwmdkqdpkvdqhammetxu.supabase.co",
    supabaseAnonKey: "sb_publishable_B16aULmEsGE_Ikr7Prb3TQ__yiVtJ5K",
    // Demo-only password; this is not authentication and must not protect real submissions.
    demoPassword: "treehole2026"
  };
  const STORAGE_KEY = "heart-treehole-entries-v1";
  const MAX_AUDIO_BYTES = 2 * 1024 * 1024;
  const MAX_MESSAGE_LENGTH = 800;
  const BLOCKED_TERMS = ["身份证号", "银行卡号", "家庭住址", "手机号", "微信号"];
  const PERSONAL_DATA_PATTERNS = [
    /(?:^|\D)1[3-9]\d{9}(?:$|\D)/,
    /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i,
    /(?:^|\D)\d{17}[\dXx](?:$|\D)/
  ];
  const MOODS = ["学习", "人际", "情绪", "感谢", "寄语"];
  const hasSupabaseConfig = Boolean(CONFIG.supabaseUrl || CONFIG.supabaseAnonKey);
  const supabaseConfigured = Boolean(CONFIG.supabaseUrl && CONFIG.supabaseAnonKey);
  const supabaseEnabled = supabaseConfigured && Boolean(window.supabase?.createClient);
  const supabaseSetupError = () => !supabaseConfigured
    ? "Supabase URL 和 anon key 都需要填写。"
    : "Supabase 客户端加载失败。请检查网络连接或 SDK 地址。";
  const supabase = supabaseEnabled
    ? window.supabase.createClient(CONFIG.supabaseUrl, CONFIG.supabaseAnonKey)
    : null;

  let entries = [];
  let selectedFilter = "全部";
  let currentAudio = null;
  let recorder = null;
  let audioChunks = [];
  let audioStream = null;
  let adminSession = false;

  const byId = (id) => document.getElementById(id);
  const form = byId("entry-form");
  const errorBox = byId("form-error");
  const messageInput = byId("message");
  const audioFileInput = byId("audio-file");
  const audioPreview = byId("audio-preview");
  const audioStatus = byId("audio-status");
  const adminDialog = byId("admin-dialog");
  const adminLogin = byId("admin-login");
  const adminPanel = byId("admin-panel");

  function localEntries() {
    try {
      const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || "[]");
      return Array.isArray(saved) ? saved : [];
    } catch (error) {
      console.error("Could not read local submissions:", error);
      throw new Error("无法读取本地保存的数据，请检查浏览器存储设置。");
    }
  }

  function saveLocal(entriesToSave) {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(entriesToSave));
    } catch (error) {
      console.error("Could not save submission:", error);
      throw new Error("保存失败：浏览器存储空间可能已满，请移除语音附件后重试。");
    }
  }

  async function loadEntries() {
    if (hasSupabaseConfig && !supabaseEnabled) {
      throw new Error(`${supabaseSetupError()} 未切换到本地演示存储。`);
    }
    if (supabaseEnabled) {
      const { data, error } = await supabase
        .from("public_entries")
        .select("id, created_at, author_label, display_name, show_name, tags, message, visibility, audio_data")
        .eq("visibility", "public")
        .order("created_at", { ascending: false });
      if (error) throw new Error(`读取公开来信失败：${error.message}`);
      entries = data || [];
    } else {
      entries = localEntries().sort((a, b) => new Date(b.created_at) - new Date(a.created_at));
    }
    renderWall();
    byId("entry-count").textContent = String(entries.length);
  }

  function setFieldError(message) {
    errorBox.textContent = message;
    errorBox.classList.remove("hidden");
  }

  function clearFieldError() {
    errorBox.textContent = "";
    errorBox.classList.add("hidden");
  }

  function escapeHtml(value) {
    return String(value).replace(/[&<>"']/g, (char) => ({
      "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
    })[char]);
  }

  function formatDate(dateValue) {
    const date = new Date(dateValue);
    if (Number.isNaN(date.getTime())) return "刚刚";
    return new Intl.DateTimeFormat("zh-CN", { month: "long", day: "numeric" }).format(date);
  }

  function renderWall() {
    const grid = byId("letter-grid");
    const visibleEntries = entries.filter((entry) =>
      entry.visibility === "public" && (selectedFilter === "全部" || (entry.tags || []).includes(selectedFilter))
    );
    grid.replaceChildren();
    byId("empty-state").classList.toggle("hidden", visibleEntries.length > 0);
    grid.classList.toggle("hidden", visibleEntries.length === 0);

    visibleEntries.forEach((entry) => {
      const card = document.createElement("article");
      card.className = "letter-card";
      const author = entry.show_name && entry.display_name ? entry.display_name : (entry.author_label || "树洞小精灵");
      const tags = (entry.tags || []).map((tag) => `<span class="tag">${escapeHtml(tag)}</span>`).join("");
      card.innerHTML = `
        <div class="card-top"><span class="card-author">${escapeHtml(author)}</span><time class="card-date">${escapeHtml(formatDate(entry.created_at))}</time></div>
        <p class="card-message">${escapeHtml(entry.message)}</p>
        <div class="card-bottom">${tags}</div>`;
      if (entry.audio_data) {
        const audio = document.createElement("audio");
        audio.className = "card-audio";
        audio.controls = true;
        audio.preload = "none";
        audio.src = entry.audio_data;
        audio.setAttribute("aria-label", `${author}分享的语音`);
        card.append(audio);
      }
      grid.append(card);
    });
  }

  function setAudio(data, name) {
    if (currentAudio) URL.revokeObjectURL(currentAudio);
    currentAudio = data;
    audioPreview.src = data;
    audioPreview.classList.remove("hidden");
    audioStatus.textContent = name || "语音已准备好";
  }

  function clearAudio() {
    if (currentAudio) URL.revokeObjectURL(currentAudio);
    currentAudio = null;
    audioPreview.removeAttribute("src");
    audioPreview.classList.add("hidden");
    audioFileInput.value = "";
    audioStatus.textContent = "录音需授权麦克风";
  }

  function toDataUrl(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result);
      reader.onerror = () => reject(new Error("语音文件读取失败，请重试。"));
      reader.readAsDataURL(file);
    });
  }

  async function handleSubmit(event) {
    event.preventDefault();
    clearFieldError();
    if (hasSupabaseConfig && !supabaseEnabled) {
      return setFieldError(`${supabaseSetupError()} 投稿未保存。`);
    }
    const data = new FormData(form);
    const message = String(data.get("message") || "").trim();
    const identity = data.get("identity");
    const visibility = data.get("visibility");
    const name = String(data.get("displayName") || "").trim();
    const tags = data.getAll("tags").filter((tag) => MOODS.includes(tag));
    const showName = identity === "named" && byId("show-name").checked;

    if (!message) return setFieldError("请先写下想分享的内容。");
    if (message.length > MAX_MESSAGE_LENGTH) return setFieldError(`内容最多 ${MAX_MESSAGE_LENGTH} 个字。`);
    if (identity === "named" && !name) return setFieldError("请填写你想使用的名字或昵称。");
    const blockedTerm = BLOCKED_TERMS.find((term) => message.includes(term));
    if (blockedTerm) return setFieldError(`内容中可能包含个人敏感信息（${blockedTerm}），请删除后再提交。`);
    if (PERSONAL_DATA_PATTERNS.some((pattern) => pattern.test(message))) {
      return setFieldError("内容中可能包含手机号、邮箱或身份证号码，请删除个人信息后再提交。");
    }
    if (name.length > 24) return setFieldError("名字或昵称最多 24 个字。");

    let audioData = null;
    if (currentAudio) {
      try {
        if (currentAudio.startsWith("blob:")) {
          const response = await fetch(currentAudio);
          const blob = await response.blob();
          audioData = await toDataUrl(new File([blob], "voice.webm", { type: blob.type }));
        } else {
          audioData = currentAudio;
        }
      } catch (error) {
        return setFieldError(error.message || "语音附件读取失败。");
      }
    }
    const entry = {
      id: crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(16).slice(2)}`,
      created_at: new Date().toISOString(),
      author_label: identity === "anonymous" ? `树洞小精灵#${Math.floor(1000 + Math.random() * 9000)}` : "班级同学",
      display_name: identity === "named" ? name : null,
      show_name: showName,
      tags,
      message,
      visibility,
      audio_data: audioData
    };

    try {
      if (supabaseEnabled) {
        const { error } = await supabase.from("entries").insert({
          author_label: entry.author_label,
          display_name: entry.display_name,
          show_name: entry.show_name,
          tags: entry.tags,
          message: entry.message,
          visibility: entry.visibility,
          audio_data: entry.audio_data
        });
        if (error) throw new Error(`提交失败：${error.message}`);
      } else {
        const allEntries = localEntries();
        allEntries.push(entry);
        saveLocal(allEntries);
      }
      form.reset();
      byId("name-row").classList.add("hidden");
      document.querySelectorAll(".identity-option").forEach((option) => option.classList.toggle("selected", option.dataset.identity === "anonymous"));
      document.querySelectorAll(".privacy-option").forEach((option) => option.classList.toggle("selected", option.dataset.visibility === "private"));
      clearAudio();
      byId("char-count").textContent = "0 / 800";
      await loadEntries();
      byId("thanks-dialog").showModal();
    } catch (error) {
      console.error(error);
      setFieldError(error.message || "提交未成功，请稍后重试。");
    }
  }

  function selectRecordButton() {
    const button = byId("record-button");
    button.addEventListener("click", async () => {
      if (recorder && recorder.state === "recording") {
        recorder.stop();
        button.textContent = "◉ 开始录音";
        return;
      }
      if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) {
        audioStatus.textContent = "此浏览器不支持录音，请上传语音文件";
        return;
      }
      try {
        audioStream = await navigator.mediaDevices.getUserMedia({ audio: true });
        const preferred = ["audio/webm;codecs=opus", "audio/webm", "audio/mp4"].find((type) => MediaRecorder.isTypeSupported(type));
        recorder = preferred ? new MediaRecorder(audioStream, { mimeType: preferred }) : new MediaRecorder(audioStream);
        audioChunks = [];
        recorder.ondataavailable = (event) => {
          if (event.data.size) audioChunks.push(event.data);
        };
        recorder.onstop = () => {
          const recording = new Blob(audioChunks, { type: recorder.mimeType || "audio/webm" });
          audioStream?.getTracks().forEach((track) => track.stop());
          audioStream = null;
          if (recording.size > MAX_AUDIO_BYTES) {
            audioStatus.textContent = "录音超过 2MB，请重新录短一些";
            return;
          }
          const url = URL.createObjectURL(recording);
          setAudio(url, `录音已准备好（${(recording.size / 1024).toFixed(0)} KB）`);
        };
        recorder.start();
        button.textContent = "■ 停止录音";
        audioStatus.textContent = "正在录音…再次点击停止";
      } catch (error) {
        audioStatus.textContent = error.name === "NotAllowedError" ? "未获得麦克风权限，可改为上传语音" : "无法启动录音，请改为上传语音";
      }
    });
  }

  function adminEntries() {
    return localEntries().sort((a, b) => new Date(b.created_at) - new Date(a.created_at));
  }

  function filterAdminEntries(records) {
    const visibility = byId("admin-filter").value;
    const identity = byId("admin-identity-filter").value;
    const tag = byId("admin-tag-filter").value;
    const direction = byId("admin-sort").value === "oldest" ? 1 : -1;
    return records
      .filter((entry) => visibility === "all" || entry.visibility === visibility)
      .filter((entry) => identity === "all" || (identity === "named") === Boolean(entry.display_name))
      .filter((entry) => tag === "all" || (entry.tags || []).includes(tag))
      .sort((a, b) => direction * (new Date(a.created_at) - new Date(b.created_at)));
  }

  function renderAdmin() {
    const root = byId("admin-entries");
    root.replaceChildren();
    const records = filterAdminEntries(adminEntries());
    if (!records.length) {
      root.innerHTML = '<p class="admin-warning">暂时还没有符合条件的来信。</p>';
      return;
    }
    records.forEach((entry) => {
      const item = document.createElement("article");
      item.className = "admin-entry";
      const identity = entry.display_name ? `实名：${entry.display_name}` : `匿名：${entry.author_label}`;
      const visibility = entry.visibility === "public" ? "公开" : "仅委员可见";
      item.innerHTML = `<div class="admin-entry-head"><span>${escapeHtml(identity)} · ${visibility}</span><time>${escapeHtml(new Date(entry.created_at).toLocaleString("zh-CN"))}</time></div><p>${escapeHtml(entry.message)}</p><div class="admin-entry-head"><span>${(entry.tags || []).map(escapeHtml).join("、") || "无标签"}</span></div>`;
      const actions = document.createElement("div");
      actions.className = "admin-entry-actions";
      if (entry.audio_data) {
        const download = document.createElement("a");
        download.href = entry.audio_data;
        download.download = `treehole-${entry.id}.audio`;
        download.textContent = "下载语音";
        actions.append(download);
      }
      const remove = document.createElement("button");
      remove.type = "button";
      remove.className = "delete-entry";
      remove.textContent = "删除";
      remove.addEventListener("click", () => {
        if (!window.confirm("确定删除这封来信吗？此操作无法撤销。")) return;
        try {
          saveLocal(adminEntries().filter((record) => record.id !== entry.id));
          loadEntries().catch((error) => console.error(error));
          renderAdmin();
        } catch (error) {
          window.alert(error.message);
        }
      });
      actions.append(remove);
      item.append(actions);
      root.append(item);
    });
  }

  function downloadFile(filename, content, mimeType) {
    const blob = new Blob(["\ufeff", content], { type: mimeType });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = filename;
    anchor.click();
    URL.revokeObjectURL(url);
  }

  function exportEntries(format) {
    const records = supabaseEnabled ? entries : adminEntries();
    if (!records.length) {
      window.alert("暂无可导出的来信。");
      return;
    }
    const columns = ["时间", "身份", "昵称", "公开姓名", "范围", "标签", "内容", "语音附件"];
    const rows = records.map((entry) => [
      new Date(entry.created_at).toLocaleString("zh-CN"),
      entry.display_name ? "实名" : "匿名",
      entry.display_name || entry.author_label,
      entry.show_name ? "是" : "否",
      entry.visibility === "public" ? "公开" : "仅委员可见",
      (entry.tags || []).join("、"),
      entry.message,
      entry.audio_data ? "已附语音（请在后台逐条下载）" : ""
    ]);
    const safeCell = (value) => `"${String(value ?? "").replace(/"/g, '""')}"`;
    const content = format === "csv"
      ? [columns, ...rows].map((row) => row.map(safeCell).join(",")).join("\r\n")
      : records.map((entry) => format === "md"
        ? `## ${new Date(entry.created_at).toLocaleString("zh-CN")}\n\n- 身份：${entry.display_name ? `实名（${entry.display_name}）` : `匿名（${entry.author_label}）`}\n- 范围：${entry.visibility === "public" ? "公开" : "仅委员可见"}\n- 标签：${(entry.tags || []).join("、") || "无"}\n- 语音：${entry.audio_data ? "已附（请在后台逐条下载）" : "无"}\n\n${entry.message}`
        : `[${new Date(entry.created_at).toLocaleString("zh-CN")}] ${entry.display_name ? `实名（${entry.display_name}）` : `匿名（${entry.author_label}）`} | ${entry.visibility === "public" ? "公开" : "仅委员可见"} | ${(entry.tags || []).join("、") || "无标签"}\n${entry.message}\n语音：${entry.audio_data ? "已附（请在后台逐条下载）" : "无"}`
      ).join("\n\n---\n\n");
    const extensions = { csv: ["csv", "text/csv;charset=utf-8"], md: ["md", "text/markdown;charset=utf-8"], txt: ["txt", "text/plain;charset=utf-8"] };
    downloadFile(`心语树洞来信-${new Date().toISOString().slice(0, 10)}.${extensions[format][0]}`, content, extensions[format][1]);
  }

  async function loginAdmin(event) {
    event.preventDefault();
    const error = byId("admin-error");
    error.classList.add("hidden");
    if (hasSupabaseConfig && !supabaseEnabled) {
      error.textContent = `${supabaseSetupError()} 后台未登录。`;
      error.classList.remove("hidden");
      return;
    }
    if (supabaseEnabled) {
      const { error: authError } = await supabase.auth.signInWithPassword({
        email: byId("admin-email").value,
        password: byId("admin-password").value
      });
      if (authError) {
        error.textContent = `登录失败：${authError.message}`;
        error.classList.remove("hidden");
        return;
      }
      adminSession = true;
      await renderSupabaseAdmin();
      return;
    }
    if (byId("admin-password").value !== CONFIG.demoPassword) {
      error.textContent = "密码不正确。演示密码可在 app.js 的 CONFIG.demoPassword 中修改。";
      error.classList.remove("hidden");
      return;
    }
    adminSession = true;
    adminLogin.classList.add("hidden");
    adminPanel.classList.remove("hidden");
    renderAdmin();
  }

  async function renderSupabaseAdmin() {
    const { data, error } = await supabase.from("entries")
      .select("id, created_at, author_label, display_name, show_name, tags, message, visibility, audio_data")
      .order("created_at", { ascending: false });
    if (error) {
      window.alert(`读取后台来信失败：${error.message}`);
      return;
    }
    entries = data || [];
    adminLogin.classList.add("hidden");
    adminPanel.classList.remove("hidden");
    const root = byId("admin-entries");
    root.replaceChildren();
    filterAdminEntries(entries).forEach((entry) => {
      const item = document.createElement("article");
      item.className = "admin-entry";
      item.innerHTML = `<div class="admin-entry-head"><span>${escapeHtml(entry.display_name || entry.author_label)} · ${entry.visibility === "public" ? "公开" : "仅委员可见"}</span><time>${escapeHtml(new Date(entry.created_at).toLocaleString("zh-CN"))}</time></div><p>${escapeHtml(entry.message)}</p><div class="admin-entry-head"><span>${(entry.tags || []).map(escapeHtml).join("、") || "无标签"}</span></div>`;
      const actions = document.createElement("div");
      actions.className = "admin-entry-actions";
      if (entry.audio_data) {
        const link = document.createElement("a");
        link.href = entry.audio_data;
        link.download = `treehole-${entry.id}.audio`;
        link.textContent = "下载语音";
        actions.append(link);
      }
      const remove = document.createElement("button");
      remove.type = "button";
      remove.className = "delete-entry";
      remove.textContent = "删除";
      remove.addEventListener("click", async () => {
        if (!window.confirm("确定删除这封来信吗？此操作无法撤销。")) return;
        const { error: deleteError } = await supabase.from("entries").delete().eq("id", entry.id);
        if (deleteError) return window.alert(`删除失败：${deleteError.message}`);
        await renderSupabaseAdmin();
        await loadEntries();
      });
      actions.append(remove);
      item.append(actions);
      root.append(item);
    });
  }

  function setup() {
    document.querySelectorAll('input[name="identity"]').forEach((input) => {
      input.addEventListener("change", () => {
        const named = input.value === "named" && input.checked;
        byId("name-row").classList.toggle("hidden", !named);
        document.querySelectorAll(".identity-option").forEach((option) => option.classList.toggle("selected", option.dataset.identity === input.value && input.checked));
      });
    });
    document.querySelectorAll('input[name="visibility"]').forEach((input) => {
      input.addEventListener("change", () => {
        document.querySelectorAll(".privacy-option").forEach((option) => option.classList.toggle("selected", option.dataset.visibility === input.value && input.checked));
      });
    });
    messageInput.addEventListener("input", () => {
      byId("char-count").textContent = `${messageInput.value.length} / ${MAX_MESSAGE_LENGTH}`;
    });
    document.querySelectorAll("#wall-filters .filter-chip").forEach((button) => {
      button.addEventListener("click", () => {
        selectedFilter = button.dataset.filter;
        document.querySelectorAll("#wall-filters .filter-chip").forEach((chip) => chip.classList.toggle("active", chip === button));
        renderWall();
      });
    });
    audioFileInput.addEventListener("change", async () => {
      const file = audioFileInput.files?.[0];
      if (!file) return;
      if (!file.type.startsWith("audio/") && !/\.(mp3|wav|webm|ogg)$/i.test(file.name)) {
        audioStatus.textContent = "请选择 MP3、WAV、WebM 或 OGG 音频文件";
        audioFileInput.value = "";
        return;
      }
      if (file.size > MAX_AUDIO_BYTES) {
        audioStatus.textContent = "语音文件超过 2MB，请压缩后重试";
        audioFileInput.value = "";
        return;
      }
      try {
        const data = await toDataUrl(file);
        setAudio(data, `${file.name}（${(file.size / 1024).toFixed(0)} KB）`);
      } catch (error) {
        audioStatus.textContent = error.message;
      }
    });
    selectRecordButton();
    form.addEventListener("submit", handleSubmit);
    document.querySelectorAll("[data-close]").forEach((button) => {
      button.addEventListener("click", () => byId(button.dataset.close).close());
    });
    document.querySelectorAll(".admin-open").forEach((button) => button.addEventListener("click", () => {
      adminLogin.classList.remove("hidden");
      adminPanel.classList.add("hidden");
      byId("admin-password").value = "";
      adminDialog.showModal();
    }));
    byId("admin-login-form").addEventListener("submit", (event) => loginAdmin(event).catch((error) => {
      console.error(error);
      window.alert(`后台登录失败：${error.message}`);
    }));
    byId("admin-logout").addEventListener("click", async () => {
      if (supabaseEnabled) await supabase.auth.signOut();
      adminSession = false;
      adminPanel.classList.add("hidden");
      adminLogin.classList.remove("hidden");
    });
    ["admin-filter", "admin-identity-filter", "admin-tag-filter", "admin-sort"].forEach((id) => byId(id).addEventListener("change", () => {
      if (!adminSession) return;
      if (supabaseEnabled) renderSupabaseAdmin().catch((error) => window.alert(error.message));
      else renderAdmin();
    }));
    document.querySelectorAll(".export-button").forEach((button) => button.addEventListener("click", () => {
      exportEntries(button.dataset.export);
    }));

    if (!supabaseEnabled) {
      if (hasSupabaseConfig) {
        document.querySelector("#admin-login > p:not(.eyebrow)").textContent = `${supabaseSetupError()} 后台不可用；未启用本地存储回退。`;
        document.querySelector("#admin-login .field-label").textContent = "Supabase 密码";
        document.querySelector("#admin-login-form button[type='submit']").disabled = true;
      }
      const count = localEntries().length;
      byId("entry-count").textContent = String(count);
    } else {
      document.querySelector("#admin-login .eyebrow").textContent = "SECURE COUNSELOR SIGN-IN";
      document.querySelector("#admin-login > p:not(.eyebrow)").textContent = "使用已授权的心理委员 Supabase Auth 账户登录。";
      byId("admin-email-row").classList.remove("hidden");
      document.querySelector("#admin-login label[for='admin-password']").textContent = "账户密码";
      byId("admin-email").required = true;
      byId("admin-password").autocomplete = "current-password";
      document.querySelector("#admin-login-form button[type='submit']").disabled = false;
    }
    loadEntries().catch((error) => {
      console.error(error);
      byId("empty-state").querySelector("p").textContent = error.message;
    });
    const termEnd = new Date("2027-01-20T23:59:59");
    const remaining = Math.ceil((termEnd - new Date()) / 86400000);
    byId("countdown").textContent = remaining > 0
      ? `距离本学期结束还有 ${remaining} 天，记得给自己一个小小拥抱。`
      : "不论学期如何收尾，都别忘了给自己一个小小拥抱。";
  }

  setup();
})();
