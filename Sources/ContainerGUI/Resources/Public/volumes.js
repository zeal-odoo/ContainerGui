"use strict";

globalThis.VolumeDashboard = (() => {
  function statusFor(item) {
    const fs = item.filesystem;
    if (!fs || !Number.isSafeInteger(fs.totalBytes) || fs.totalBytes <= 0 ||
        !Number.isSafeInteger(fs.freeBytes) || fs.freeBytes < 0 || fs.freeBytes > fs.totalBytes) {
      return { label: "无法检测", tone: "unknown" };
    }
    const low = fs.freeBytes / fs.totalBytes < 0.1;
    const inUse = item.attachments.some((link) => link.state === "running");
    if (fs.hasErrors) return { label: "文件系统错误", tone: "error", low };
    if (!inUse && fs.needsRecovery) return { label: "需检查卸载状态", tone: "stopping", low };
    if (low) return { label: "空间不足", tone: "stopping", low };
    return { label: "未见异常标记", tone: "running", low };
  }

  function matches(item, status, query, filter) {
    if (filter === "attention" && status.tone === "running" && item.filesystem?.hasJournal === true) return false;
    if (filter === "unprotected" && item.filesystem?.hasJournal !== false) return false;
    if (filter === "unused" && item.attachments.length) return false;
    return [item.name, ...item.attachments.map((link) => link.containerId)]
      .some((name) => name.toLowerCase().includes(query.trim().toLowerCase()));
  }

  function start(request, formatBytes) {
    const get = (id) => document.getElementById(id);
    const section = get("volumesSection");
    const cards = get("volumeCards");
    const search = get("volumeSearch");
    const filter = get("volumeFilter");
    const refreshButton = get("refreshVolumesButton");
    const status = get("volumeStatus");
    let active = false;
    let snapshot = null;
    let controller = null;

    function node(tag, text, className = "") {
      const element = document.createElement(tag);
      element.className = className;
      element.textContent = text;
      return element;
    }

    function card(item, health) {
      const fs = item.filesystem;
      const view = node("article", "", "disk-card");
      const heading = node("div", "", "disk-card-heading");
      const title = node("h2", item.name);
      title.setAttribute("translate", "no");
      heading.append(title, node("span", health.label, "pill " + health.tone));
      const facts = node("div", "", "disk-facts");
      facts.append(node("span", item.format));
      if (fs?.hasJournal === true) {
        facts.append(node("span", "日志保护已开启", "pill running"));
        if (item.journalMode) facts.append(node("code", item.journalMode));
      } else if (fs?.hasJournal === false) {
        facts.append(node("span", "日志保护未开启", "pill stopping"));
      } else {
        facts.append(node("span", "日志保护状态未知"));
      }
      const capacity = node("div", "", "disk-capacity");
      capacity.append(node("span", "配置容量"), node("strong", formatBytes(item.capacityBytes)));
      view.append(heading, facts, capacity);
      if (health.tone !== "unknown") {
        const used = fs.totalBytes - fs.freeBytes;
        const usage = node("div", "", "disk-usage");
        usage.append(node("span", "卷内已用 / 总量"), node("strong", formatBytes(used) + " / " + formatBytes(fs.totalBytes)));
        const meter = node("meter", "");
        meter.setAttribute("aria-label", "卷内用量");
        meter.max = fs.totalBytes;
        meter.value = used;
        const free = node("div", "", "disk-usage" + (health.low ? " disk-space-warning" : ""));
        free.append(node("span", health.low ? "可用空间不足 10%" : "空闲空间"), node("strong", formatBytes(fs.freeBytes)));
        view.append(usage, meter, free);
      } else {
        view.append(node("span", "无法读取卷内用量", "quiet"));
      }
      const host = node("div", "", "disk-usage");
      host.append(node("span", "Mac 占用"), node("strong", formatBytes(item.allocatedBytes)));
      const links = node("div", "", "disk-space");
      if (!item.attachments.length) links.append(node("span", "未关联容器", "quiet"));
      for (const link of item.attachments) {
        const row = node("p", "");
        row.append(node("code", link.containerId + " → " + link.destination),
          node("span", link.state === "running" ? "运行中" : "未运行"),
          node("span", " · "), node("span", link.readOnly ? "只读" : "读写"));
        links.append(row);
      }
      view.append(host, links);
      return view;
    }

    function render() {
      cards.replaceChildren();
      const entries = snapshot?.items.map((item) => ({ item, health: statusFor(item) })) || [];
      get("volumeCount").textContent = snapshot ? entries.length : "—";
      get("journalCount").textContent = snapshot ? entries.filter(({ item }) => item.filesystem?.hasJournal).length : "—";
      get("lowSpaceCount").textContent = snapshot ? entries.filter(({ health }) => health.low).length : "—";
      get("unusedCount").textContent = snapshot ? entries.filter(({ item }) => !item.attachments.length).length : "—";
      if (!snapshot) return;
      for (const { item, health } of entries) {
        if (matches(item, health, search.value, filter.value)) cards.append(card(item, health));
      }
      if (!cards.children.length) cards.append(node("p", entries.length ? "没有符合条件的数据卷" : "暂无命名数据卷", "quiet"));
      globalThis.ContainerGUII18n?.apply(section);
    }

    async function refresh() {
      if (!active || document.visibilityState !== "visible" || controller) return;
      const pending = new AbortController();
      controller = pending;
      refreshButton.disabled = true;
      if (!snapshot) status.textContent = "正在读取数据卷…";
      const timeout = window.setTimeout(() => pending.abort(), 25000);
      try {
        const value = await request("/api/v1/volumes", { signal: pending.signal });
        if (controller !== pending) return;
        if (pending.signal.aborted || !Array.isArray(value.items)) throw new Error();
        snapshot = value;
        status.replaceChildren(node("span", "上次成功检测"), node("time", " " + new Date(value.observedAt).toLocaleTimeString()));
        render();
      } catch {
        if (controller !== pending) return;
        snapshot = null;
        render();
        status.textContent = "数据卷读取失败，将自动重试";
      } finally {
        window.clearTimeout(timeout);
        if (controller === pending) {
          controller = null;
          refreshButton.disabled = false;
        }
      }
    }

    function sync() {
      if (active && document.visibilityState === "visible") return void refresh();
      controller?.abort();
      controller = null;
      snapshot = null;
      refreshButton.disabled = false;
      render();
    }

    search.addEventListener("input", render);
    filter.addEventListener("change", render);
    refreshButton.addEventListener("click", refresh);
    document.addEventListener("visibilitychange", sync);
    window.setInterval(refresh, 5000);
    return { setActive(value) {
      if (active === value) return;
      active = value;
      sync();
    } };
  }

  return { start, statusFor, matches };
})();
