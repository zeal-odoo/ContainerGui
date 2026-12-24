"use strict";

const ENDPOINTS = {
  appInfo: "/api/v1",
  updateCheck: "/api/v1/update-check",
  health: "/api/v1/system/health",
  systemStart: "/api/v1/system/start",
  containers: "/api/v1/containers",
  metrics: "/api/v1/containers/metrics",
  ane: "/api/v1/system/ane",
  images: "/api/v1/images",
  imagePull: "/api/v1/images/pull",
  imageDelete: "/api/v1/images/delete",
  registryRepositories: "/api/v1/registry-search/repositories",
  registryTags: "/api/v1/registry-search/tags",
  operations: "/api/v1/operations/"
};
const REFRESH_INTERVAL_MS = 5000;
const LOG_DISPLAY_LIMIT = 64 * 1024;
const KEEP_ALIVE_ARGUMENTS = ["/bin/bash", "-lc", "exec sleep infinity"];
const DIALOG_EXIT_DURATION_MS = 180;
const DETAIL_ENTER_DURATION_MS = 420;
const PANE_EXIT_DURATION_MS = 160;
const DISCLOSURE_DURATION_MS = 280;
const TOAST_EXIT_DURATION_MS = 160;
const dialogCloseTimers = new WeakMap();
let detailCloseTimer = null;
let detailRevealTimer = null;
let imagesCollapseTimer = null;
let toastVisibilityTimer = null;
let toastExitTimer = null;

const elements = Object.fromEntries([
  "pageTitle", "containersSection", "volumesSection", "diskHealthSection", "detailState", "detailExtraFacts", "workspaceOperationStatus",
  "appVersionBadge", "checkUpdatesButton", "versionBadge", "healthCard", "healthLabel", "healthDetail",
  "startSystemButton", "systemStartHint", "systemOperationStatus",
  "totalCount", "runningCount", "stoppedCount", "observedAt", "searchInput", "labelInput", "labelOptions",
  "hostUsageStatus", "hostCPUValue", "hostCPUDetail", "hostCPUMeter",
  "hostMemoryValue", "hostMemoryDetail", "hostMemoryMeter",
  "anePowerStatus", "anePowerValue", "anePowerWindow", "aneUtilizationValue",
  "loadingState", "emptyState", "errorState", "tableWrap", "containerRows",
  "runningContainerRows", "inactiveContainerRows", "runningContainerGroup", "inactiveContainerGroup",
  "runningContainerCount", "inactiveContainerCount",
  "detailPanel", "detailPlaceholder", "detailContent", "detailTitle", "detailFacts",
  "sshConnectionPanel", "sshStatusLabel", "sshConnectionCommand", "copySSHCommandButton",
  "containerActions", "operationStatus", "closeDetailButton", "loadLogsButton", "followLogsButton",
  "logStatus", "logOutput", "rawDetail", "confirmDialog", "confirmTitle", "confirmMessage",
  "confirmTarget", "confirmActionButton", "toast", "imagesSection", "toggleImagesButton",
  "imageSectionBody", "openPullImageButton",
  "imageOperationStatus", "imagePullProgress", "imagePullProgressLabel", "imagePullProgressValue",
  "imagePullProgressBar", "imageLoadingState",
  "imageEmptyState", "imageErrorState", "imageTableWrap", "imageTableBody", "localImagePagination",
  "previousLocalImagesButton", "localImagePageNumbers", "nextLocalImagesButton", "pullImageDialog",
  "pullImageForm", "pullImageRegistry", "pullImageReference", "pullImagePlatform", "pullRegistryError",
  "pullReferenceError", "pullPlatformError", "pullFormStatus", "cancelPullImageButton", "submitPullImageButton",
  "openCreateContainerButton", "localImageOptions", "createContainerDialog", "createContainerForm",
  "createName", "createImage", "createCPUs", "createMemory", "createPorts", "createEnvironment",
  "createArguments", "createStartAfter", "createNameError", "createImageError", "createCPUsError",
  "createMemoryError", "createPortsError", "createEnvironmentError", "createArgumentsError",
  "createSharedDirectorySection", "createSharedDirectoryLabel", "createSharedDirectoryHelp",
  "createSharedHostPath", "createSharedContainerPath", "createSharedHostPathError",
  "createSharedContainerPathError", "createOdooDatabaseFields", "createOdooDatabaseHost",
  "createOdooDatabasePort", "createOdooDatabaseHostError", "createOdooDatabasePortError",
  "createSSHEnabled", "createSSHFields", "createSSHLoginAsRoot", "createSSHHostPort", "createSSHUsername",
  "createSSHPublicKey", "createSSHPublicKeyFile", "createSSHHostPortError",
  "createSSHUsernameError", "createSSHPublicKeyError", "generateSSHKeyPairButton",
  "generatedSSHKeyStatus", "createKeepAlive",
  "createFormStatus", "cancelCreateContainerButton", "submitCreateContainerButton",
  "remoteRegistrySection", "remoteRegistryForm", "remoteSearchQuery",
  "searchRemoteRepositoriesButton", "remoteRepositoryCount", "remoteRepositoryStatus",
  "remoteRepositoryError", "remoteRepositoryResults", "remoteRepositoryPagination",
  "previousRepositoriesButton", "remoteRepositoryPageNumbers", "nextRepositoriesButton",
  "remoteTagPanel", "remoteTagCount", "remoteTagStatus", "remoteTagError", "remoteTagResults",
  "remoteTagPagination", "previousTagsButton", "remoteTagPageNumbers", "nextTagsButton",
  "updateDialog", "updateDialogMessage", "updateCurrentVersion", "updateLatestVersion",
  "updateReleaseLink", "closeUpdateDialogButton"
].map((id) => [id, document.getElementById(id)]));

const state = {
  activeView: "containers",
  containers: [], selectedID: null, selectedDetail: null, selectedSSHStatus: null, detailController: null,
  refreshing: false, submitting: false, eventSource: null,
  logText: "", logTruncated: false, logRenderTimer: null,
  systemHealth: null, startingSystem: false,
  reconnectAttempts: 0, reconnectTimer: null, metricsByID: new Map(), metricsStatus: "loading",
  metricsSnapshot: null,
  aneSnapshot: null, aneStatus: "sampling", aneController: null, aneRequestID: 0,
  images: [], imagesLoaded: false, localImagePage: 1, localImagePageSize: 10,
  containersLoaded: false, imageSubmitting: false, createSubmitting: false,
  remoteRepositories: [], remoteRepositoryPage: 0, remoteRepositoryPageSize: 10,
  remoteRepositoryTotalCount: null, remoteRepositoryHasMore: false,
  remoteSearchParameters: null, selectedRemoteRepository: null,
  remoteTags: [], remoteTagPage: 0, remoteTagPageSize: 10,
  remoteTagTotalCount: null, remoteTagHasMore: false,
  remoteRepositoryLoading: false, remoteTagLoading: false,
  updateChecking: false, updateSummary: null
};

const stateLabels = {
  running: "运行中", stopped: "已停止", created: "已创建", stopping: "正在停止",
  error: "异常", unknown: "未知"
};
const healthLabels = {
  healthy: "系统正常", stopped: "服务已停止", unregistered: "服务未注册",
  degraded: "服务异常", unavailable: "服务不可用", unknown: "状态未知"
};

function renderWorkspace() {
  const requested = window.location.hash.slice(1);
  const view = ["containers", "images", "registry", "volumes", "disks"].includes(requested) ? requested : "containers";
  if (state.activeView === "containers" && view !== "containers") {
    stopFollowingLogs("已停止跟随");
    globalThis.ContainerGUIAILogs?.setContainer(null);
  }
  if (view === "containers") globalThis.ContainerGUIAILogs?.setContainer(state.selectedID || null);
  state.activeView = view;
  elements.containersSection.hidden = view !== "containers";
  elements.imagesSection.hidden = view !== "images";
  elements.remoteRegistrySection.hidden = view !== "registry";
  elements.volumesSection.hidden = view !== "volumes";
  globalThis.ContainerGUIVolumes?.setActive(view === "volumes");
  elements.diskHealthSection.hidden = view !== "disks";
  globalThis.ContainerGUIDisks?.setActive(view === "disks");
  elements.pageTitle.textContent = { containers: "容器", images: "本机镜像", registry: "镜像仓库", volumes: "数据卷", disks: "硬盘健康" }[view];
  elements.openCreateContainerButton.hidden = view === "registry" || view === "disks" || view === "volumes";
  for (const link of document.querySelectorAll("[data-view]")) {
    if (link.dataset.view === view) link.setAttribute("aria-current", "page");
    else link.removeAttribute("aria-current");
  }
}

function shortImageReference(reference) {
  return reference ? reference.replace(/^docker\.io\/(library\/)?/, "") : "—";
}

function prefersReducedMotion() {
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

function openDialog(dialog, focusTarget = null) {
  const pendingClose = dialogCloseTimers.get(dialog);
  if (pendingClose !== undefined) {
    window.clearTimeout(pendingClose);
    dialogCloseTimers.delete(dialog);
  }
  dialog.classList.remove("is-closing");
  if (!dialog.open) dialog.showModal();
  if (focusTarget) {
    window.requestAnimationFrame(() => focusTarget.focus({ preventScroll: true }));
  }
}

function closeDialog(dialog, returnValue = "") {
  if (!dialog.open || dialog.classList.contains("is-closing")) return;
  if (prefersReducedMotion()) {
    dialog.close(returnValue);
    return;
  }
  dialog.classList.add("is-closing");
  const timer = window.setTimeout(() => {
    dialogCloseTimers.delete(dialog);
    if (dialog.open) dialog.close(returnValue);
    dialog.classList.remove("is-closing");
  }, DIALOG_EXIT_DURATION_MS);
  dialogCloseTimers.set(dialog, timer);
}

function revealDetailContent() {
  if (detailCloseTimer !== null) {
    window.clearTimeout(detailCloseTimer);
    detailCloseTimer = null;
  }
  if (detailRevealTimer !== null) {
    window.clearTimeout(detailRevealTimer);
    detailRevealTimer = null;
  }
  elements.detailPanel.classList.remove("is-detail-transitioning");
  elements.detailContent.classList.remove("is-closing", "is-revealing");
  elements.detailPlaceholder.classList.remove("is-revealing");
  elements.detailPlaceholder.hidden = true;
  elements.detailContent.hidden = false;
  if (!prefersReducedMotion()) {
    void elements.detailPanel.offsetWidth;
    elements.detailPanel.classList.add("is-detail-transitioning");
    elements.detailContent.classList.add("is-revealing");
    detailRevealTimer = window.setTimeout(() => {
      detailRevealTimer = null;
      elements.detailPanel.classList.remove("is-detail-transitioning");
      elements.detailContent.classList.remove("is-revealing");
    }, DETAIL_ENTER_DURATION_MS);
  }
}

async function fetchJSON(path, options = {}) {
  const response = await fetch(path, {
    ...options,
    headers: { "Accept": "application/json", ...(options.headers || {}) }
  });
  const payload = await response.json().catch(() => null);
  if (!response.ok) {
    const error = new Error(payload?.message || `请求失败（HTTP ${response.status}）`);
    error.problem = payload;
    throw error;
  }
  return payload;
}

async function loadApplicationVersion() {
  try {
    const appInfo = await fetchJSON(ENDPOINTS.appInfo);
    elements.appVersionBadge.textContent = appInfo.version ? `GUI v${appInfo.version}` : "GUI 版本未知";
  } catch {
    elements.appVersionBadge.textContent = "GUI 版本未知";
  }
}

function shouldRunAutomaticCheck() {
  if (!globalThis.ContainerGUIUpdate) return false;
  let lastCheckedAt = null;
  try {
    lastCheckedAt = globalThis.localStorage?.getItem(ContainerGUIUpdate.STORAGE_KEY) ?? null;
  } catch {
    // Storage may be disabled; a one-off check is still safe.
  }
  return ContainerGUIUpdate.shouldRunAutomaticCheck(lastCheckedAt);
}

function recordAutomaticCheck() {
  try {
    globalThis.localStorage?.setItem(ContainerGUIUpdate.STORAGE_KEY, String(Date.now()));
  } catch {
    // Storage may be disabled; update discovery must remain optional.
  }
}

function setUpdateChecking(checking) {
  state.updateChecking = checking;
  elements.checkUpdatesButton.disabled = checking;
  elements.checkUpdatesButton.setAttribute("aria-busy", String(checking));
  elements.checkUpdatesButton.textContent = checking ? "正在检查更新…" : "检查更新";
}

function renderUpdateDialog(summary) {
  elements.updateCurrentVersion.textContent = summary.currentVersion;
  elements.updateLatestVersion.textContent = summary.latestVersion;
  elements.updateDialogMessage.textContent = `当前版本 ${summary.currentVersion} · 最新版本 ${summary.latestVersion}`;
  elements.updateReleaseLink.href = summary.releaseURL;
  openDialog(elements.updateDialog, elements.closeUpdateDialogButton);
  globalThis.ContainerGUII18n?.apply(elements.updateDialog);
}

async function checkForUpdates({ automatic = false } = {}) {
  if (state.updateChecking) return;
  if (automatic && !shouldRunAutomaticCheck()) return;

  setUpdateChecking(true);
  try {
    const result = await fetchJSON(ENDPOINTS.updateCheck);
    const releaseURL = globalThis.ContainerGUIUpdate?.validatedReleaseURL(result.releaseURL);
    if (!releaseURL ||
        typeof result.currentVersion !== "string" ||
        typeof result.latestVersion !== "string" ||
        typeof result.updateAvailable !== "boolean") {
      throw new Error("暂时无法检查更新，请稍后重试。");
    }
    state.updateSummary = {
      currentVersion: result.currentVersion,
      latestVersion: result.latestVersion,
      updateAvailable: result.updateAvailable,
      releaseURL
    };
    if (state.updateSummary.updateAvailable) renderUpdateDialog(state.updateSummary);
    else if (!automatic) showToast("当前已是最新版本");
  } catch {
    if (!automatic) showToast("暂时无法检查更新，请稍后重试。");
  } finally {
    if (automatic) recordAutomaticCheck();
    setUpdateChecking(false);
  }
}

function setBusy(busy) {
  state.refreshing = busy;
}

function renderHealth(health) {
  state.systemHealth = health;
  const compatibility = health.tool?.compatibility || "unrecognized";
  const version = health.tool?.semanticVersion || "未知版本";
  elements.versionBadge.textContent = compatibility === "supported" ? `container ${version}` : "CLI 不可用";
  elements.healthLabel.textContent = healthLabels[health.serviceState] || healthLabels.unknown;
  elements.healthDetail.textContent = health.apiServerVersion || health.diagnosticMessage || "未返回服务版本";
  elements.healthCard.dataset.state = health.serviceState;
  elements.healthLabel.title = elements.healthDetail.textContent;
  elements.healthCard.setAttribute("aria-busy", "false");
  const dot = elements.healthCard.querySelector(".status-dot");
  dot.className = "status-dot";
  dot.classList.add(health.serviceState === "healthy" ? "healthy" :
    ["stopped", "unregistered", "degraded"].includes(health.serviceState) ? "degraded" : "unavailable");
  renderSystemStart();
}

function canStartSystem(health) {
  return health?.tool?.compatibility === "supported"
    && ["stopped", "unregistered"].includes(health.serviceState);
}

function renderSystemStart() {
  elements.startSystemButton.hidden = !canStartSystem(state.systemHealth) && !state.startingSystem;
  elements.startSystemButton.disabled = state.startingSystem;
  elements.startSystemButton.setAttribute("aria-busy", String(state.startingSystem));
  elements.startSystemButton.textContent = state.startingSystem ? "正在启动 container…" : "启动 container";
  elements.systemStartHint.hidden = elements.startSystemButton.hidden;
}

async function startSystem() {
  if (state.startingSystem || !canStartSystem(state.systemHealth)) return;
  state.startingSystem = true;
  renderSystemStart();
  showOperationStatus("正在提交操作…", false, elements.systemOperationStatus);
  try {
    const operation = await fetchJSON(ENDPOINTS.systemStart, {
      method: "POST",
      headers: { "Content-Type": "application/json", "Idempotency-Key": crypto.randomUUID() },
      body: "{}"
    });
    await pollOperation(operation.id, elements.systemOperationStatus);
  } catch (error) {
    showOperationStatus(formatProblem(error), true, elements.systemOperationStatus);
  } finally {
    await refreshDashboard();
    state.startingSystem = false;
    renderSystemStart();
  }
}

function portMappingsText(summary) {
  if (!Array.isArray(summary.publishedPorts)) return "端口信息不可用";
  if (!summary.publishedPorts.length) return "未映射";
  return summary.publishedPorts.map((port) => {
    const host = port.hostAddress.includes(":") ? `[${port.hostAddress}]` : port.hostAddress;
    const range = (start) => port.count > 1 ? `${start}-${start + port.count - 1}` : String(start);
    return `${host}:${range(port.hostPort)} → ${range(port.containerPort)}/${port.protocol.toUpperCase()}`;
  }).join("\n");
}

function renderContainers() {
  const locale = globalThis.ContainerGUII18n?.locale() || "zh-Hans";
  const query = elements.searchInput.value.trim().toLocaleLowerCase(locale);
  const filters = elements.labelInput.value.split(/[,，]/).map((part) => part.trim()).filter(Boolean);
  const visible = state.containers.filter((container) =>
    filters.every((filter) => {
      const separator = filter.indexOf("=");
      const key = separator < 0 ? filter : filter.slice(0, separator);
      return Object.hasOwn(container.labels || {}, key) &&
        (separator < 0 || container.labels[key] === filter.slice(separator + 1));
    }) &&
    [container.displayName, container.id, container.imageReference]
      .filter(Boolean)
      .some((value) => value.toLocaleLowerCase(locale).includes(query))
  );

  const focusedButton = elements.containerRows.contains(document.activeElement) ? document.activeElement : null;
  const focusedID = focusedButton?.dataset.detailId || focusedButton?.dataset.containerId;
  const focusedAction = focusedButton?.dataset.containerAction;
  elements.runningContainerRows.replaceChildren();
  elements.inactiveContainerRows.replaceChildren();
  for (const container of visible) {
    const row = document.createElement("tr");
    row.dataset.containerId = container.id;
    const nameCell = document.createElement("td");
    const name = document.createElement("span");
    name.className = "container-name";
    name.textContent = container.displayName;
    const image = document.createElement("span");
    image.className = "container-image";
    image.textContent = shortImageReference(container.imageReference);
    name.title = container.id;
    image.title = container.imageReference || "";
    nameCell.append(name);
    nameCell.append(image);
    const stateCell = document.createElement("td");
    const pill = document.createElement("span");
    pill.className = `pill ${container.state}`;
    pill.textContent = stateLabels[container.state] || stateLabels.unknown;
    stateCell.append(pill);
    const cpuCell = document.createElement("td");
    const cpu = cpuDisplay(container);
    renderMetricCell(cpuCell, { ...cpu, detail: cpu.detail?.replace("100% = ", "") });
    const memoryCell = document.createElement("td");
    const memory = memoryDisplay(container);
    memoryCell.textContent = memory.detail || memory.value;
    memoryCell.title = memory.value;
    const portsCell = document.createElement("td");
    portsCell.className = "container-ports";
    portsCell.textContent = portMappingsText(container);
    const actionCell = document.createElement("td");
    const rowActions = document.createElement("div");
    rowActions.className = "container-row-actions";
    const action = container.state === "running" ? "stop" : ["stopped", "created"].includes(container.state) ? "start" : null;
    let controlButton = null;
    if (action) {
      controlButton = document.createElement("button");
      controlButton.type = "button";
      controlButton.className = `container-control-button ${action}`;
      controlButton.dataset.containerAction = action;
      controlButton.dataset.containerId = container.id;
      controlButton.disabled = state.submitting;
      controlButton.title = action === "start" ? "启动容器" : "停止容器";
      controlButton.setAttribute("aria-label", `${controlButton.title} ${container.displayName}`);
      const icon = document.createElementNS("http://www.w3.org/2000/svg", "svg");
      icon.setAttribute("viewBox", "0 0 24 24");
      icon.setAttribute("fill", "currentColor");
      icon.setAttribute("aria-hidden", "true");
      icon.setAttribute("focusable", "false");
      const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
      path.setAttribute("d", action === "start" ? "M6 3l15 9-15 9Z" : "M5 5h14v14H5Z");
      icon.append(path);
      controlButton.append(icon);
      controlButton.addEventListener("click", () => action === "start"
        ? startContainer(container, elements.workspaceOperationStatus)
        : stopContainer(container, elements.workspaceOperationStatus));
      rowActions.append(controlButton);
    }
    const detailButton = document.createElement("button");
    detailButton.type = "button";
    detailButton.className = "detail-link";
    detailButton.textContent = "查看详情";
    detailButton.dataset.detailId = container.id;
    detailButton.dataset.detailName = container.displayName;
    detailButton.setAttribute("aria-controls", "detailContent");
    detailButton.setAttribute("aria-expanded", "false");
    detailButton.setAttribute("aria-label", `查看 ${container.displayName} 的详情`);
    detailButton.addEventListener("click", () => toggleDetail(container.id));
    rowActions.append(detailButton);
    actionCell.append(rowActions);
    row.append(nameCell, stateCell, portsCell, cpuCell, memoryCell, actionCell);
    const groupRows = container.state === "running" ? elements.runningContainerRows : elements.inactiveContainerRows;
    groupRows.append(row);
    if (focusedID === container.id) {
      const target = focusedAction && controlButton?.dataset.containerAction === focusedAction && !controlButton.disabled
        ? controlButton : detailButton;
      target.focus({ preventScroll: true });
    }
  }

  const runningCount = visible.filter((container) => container.state === "running").length;
  const inactiveCount = visible.length - runningCount;
  elements.runningContainerCount.textContent = String(runningCount);
  elements.inactiveContainerCount.textContent = String(inactiveCount);
  elements.runningContainerGroup.hidden = runningCount === 0;
  elements.inactiveContainerGroup.hidden = inactiveCount === 0;
  elements.loadingState.hidden = true;
  elements.errorState.hidden = true;
  elements.emptyState.hidden = state.containers.length !== 0;
  elements.tableWrap.hidden = visible.length === 0;
  if (state.containers.length !== 0 && visible.length === 0) {
    elements.errorState.hidden = false;
    elements.errorState.textContent = "没有符合筛选条件的容器。";
  }
  syncDetailButtons();
}

function syncDetailButtons() {
  for (const button of elements.containerRows.querySelectorAll("[data-detail-id]")) {
    const isExpanded = state.selectedID === button.dataset.detailId && !elements.detailContent.hidden;
    button.textContent = isExpanded ? "收起详情" : "查看详情";
    button.setAttribute("aria-expanded", String(isExpanded));
    button.closest("tr").classList.toggle("is-selected", isExpanded);
    button.setAttribute(
      "aria-label",
      `${isExpanded ? "收起" : "查看"} ${button.dataset.detailName} 的详情`
    );
  }
}

function toggleDetail(id) {
  if (state.selectedID === id && !elements.detailContent.hidden) {
    closeDetail();
    return;
  }
  loadDetail(id);
}

function metricFor(container) {
  if (container.state !== "running") return null;
  return state.metricsByID.get(container.id) || null;
}

function normalizeCPUPercent(cpuPercent, cpuCount) {
  const allocatedCPUCount = Number.isInteger(cpuCount) && cpuCount > 0 ? cpuCount : 1;
  return Math.min(Math.max(cpuPercent / allocatedCPUCount, 0), 100);
}

function cpuDisplay(container) {
  if (container.state !== "running") return { value: "未运行", detail: "" };
  const metric = metricFor(container);
  if (!metric) {
    return { value: state.metricsStatus === "loading" ? "读取中" : "暂不可用", detail: "" };
  }
  if (metric.cpuState !== "ready" || !Number.isFinite(metric.cpuPercent)) {
    return { value: "采样中", detail: "等待下一样本" };
  }
  const cpuCount = Number.isInteger(container.cpuCount) && container.cpuCount > 0 ? container.cpuCount : 1;
  return {
    value: formatPercent(normalizeCPUPercent(metric.cpuPercent, cpuCount)),
    detail: `100% = ${cpuCount} 核`
  };
}

function memoryDisplay(container) {
  if (container.state !== "running") return { value: "未运行", detail: "" };
  const metric = metricFor(container);
  if (!metric) {
    return { value: state.metricsStatus === "loading" ? "读取中" : "暂不可用", detail: "" };
  }
  const percentage = Number.isFinite(metric.memoryPercent) ? formatPercent(metric.memoryPercent) : "比例未知";
  return {
    value: percentage,
    detail: `${formatBytes(metric.memoryUsageBytes)} / ${formatBytes(metric.memoryLimitBytes)}`
  };
}

function storageDisplay(container) {
  if (container.state !== "running") return { value: "未运行", detail: "" };
  const metric = metricFor(container);
  if (!metric) {
    return { value: state.metricsStatus === "loading" ? "读取中" : "暂不可用", detail: "" };
  }
  const filesystem = metric.rootFilesystem;
  if (filesystem?.state !== "ready"
      || !Number.isFinite(filesystem.usagePercent)
      || !Number.isFinite(filesystem.usedBytes)
      || !Number.isFinite(filesystem.capacityBytes)
      || filesystem.capacityBytes <= 0
      || filesystem.usedBytes < 0
      || filesystem.usedBytes > filesystem.capacityBytes) {
    return { value: "暂不可用", detail: "" };
  }
  return {
    value: formatPercent(filesystem.usagePercent),
    detail: `${formatBytes(filesystem.usedBytes)} / ${formatBytes(filesystem.capacityBytes)}`
  };
}

function renderMetricCell(cell, metric) {
  const value = document.createElement("span");
  value.className = "metric-value";
  value.textContent = metric.value;
  cell.append(value);
  if (metric.detail) {
    const detail = document.createElement("span");
    detail.className = "metric-detail";
    detail.textContent = metric.detail;
    cell.append(detail);
  }
}

function updateStatistics(snapshot) {
  const labels = new Set();
  for (const container of snapshot.items) {
    for (const [key, value] of Object.entries(container.labels || {})) {
      labels.add(key);
      if (value !== "[REDACTED]") labels.add(key + "=" + value);
    }
  }
  elements.labelOptions.replaceChildren(...[...labels].sort().map((value) => new Option(value, value)));
  elements.totalCount.textContent = String(snapshot.items.length);
  elements.runningCount.textContent = String(snapshot.items.filter((item) => item.state === "running").length);
  elements.stoppedCount.textContent = String(snapshot.items.filter((item) => item.state === "stopped").length);
  elements.observedAt.textContent = formatTime(snapshot.observedAt);
}

function hostUsage(snapshot, containers) {
  const host = snapshot?.host;
  if (!host || !Number.isSafeInteger(host.cpuCount) || host.cpuCount <= 0
      || !Number.isSafeInteger(host.memoryBytes) || host.memoryBytes <= 0
      || !Array.isArray(snapshot.items)) return null;
  const samples = snapshot.items;
  const sampledIDs = new Set(samples.map((item) => item.containerId));
  if (sampledIDs.size !== samples.length) return null;
  const running = containers.filter((container) => container.state === "running");
  if (running.length !== samples.length || running.some((container) => !sampledIDs.has(container.id))) {
    return { cpuPercent: null, cpuCores: null, memoryPercent: null, memoryUsageBytes: null, status: "incomplete" };
  }
  if (samples.some((item) => !Number.isSafeInteger(item.memoryUsageBytes) || item.memoryUsageBytes < 0)) return null;
  const memoryUsageBytes = samples.reduce((sum, item) => sum + item.memoryUsageBytes, 0);
  if (!Number.isSafeInteger(memoryUsageBytes)) return null;
  const cpuReady = samples.every((item) => item.cpuState === "ready"
    && Number.isFinite(item.cpuPercent) && item.cpuPercent >= 0);
  const cpuTotal = samples.reduce((sum, item) => sum + (item.cpuPercent || 0), 0);
  const cpuCores = cpuReady && Number.isFinite(cpuTotal) ? cpuTotal / 100 : null;
  return {
    cpuPercent: cpuCores === null ? null : cpuCores / host.cpuCount * 100,
    cpuCores,
    memoryPercent: memoryUsageBytes / host.memoryBytes * 100,
    memoryUsageBytes,
    status: cpuCores === null ? "sampling" : "ready"
  };
}

function renderHostUsage() {
  const snapshot = state.metricsSnapshot;
  const usage = state.containersLoaded ? hostUsage(snapshot, state.containers) : null;
  const unavailable = state.metricsStatus === "loading" ? "读取中" : "暂不可用";
  elements.hostUsageStatus.textContent = !usage ? unavailable
    : usage.status === "incomplete" ? "统计不完整，等待下一次刷新"
    : `已更新 ${formatTime(snapshot.observedAt)}`;
  elements.hostCPUValue.textContent = Number.isFinite(usage?.cpuPercent)
    ? formatPercent(usage.cpuPercent) : usage?.status === "sampling" ? "采样中" : unavailable;
  elements.hostCPUDetail.textContent = Number.isFinite(usage?.cpuCores)
    ? `已用 ${usage.cpuCores.toFixed(2)} 核 / 主机 ${snapshot.host.cpuCount} 核` : "等待完整 CPU 样本";
  elements.hostMemoryValue.textContent = Number.isFinite(usage?.memoryPercent)
    ? formatPercent(usage.memoryPercent) : unavailable;
  elements.hostMemoryDetail.textContent = Number.isFinite(usage?.memoryUsageBytes)
    ? `${formatBytes(usage.memoryUsageBytes)} / ${formatBytes(snapshot.host.memoryBytes)}` : "等待完整内存样本";
  for (const [meter, percent] of [
    [elements.hostCPUMeter, usage?.cpuPercent],
    [elements.hostMemoryMeter, usage?.memoryPercent]
  ]) {
    meter.hidden = !Number.isFinite(percent);
    meter.value = Number.isFinite(percent) ? Math.min(percent, 100) : 0;
  }
}

function anePowerSnapshot(value) {
  if (!value || value.scope !== "host" || value.estimated !== true
      || value.utilizationPercent !== null || value.utilizationState !== "unavailable"
      || typeof value.observedAt !== "string" || !Number.isFinite(Date.parse(value.observedAt))) return null;
  if (value.state === "ready") {
    return Number.isFinite(value.watts) && value.watts >= 0
      && Number.isFinite(value.sampleSeconds) && value.sampleSeconds > 0 && value.reason === null ? value : null;
  }
  if (value.watts !== null || value.sampleSeconds !== null) return null;
  if (value.state === "sampling" && value.reason === null) return value;
  return value.state === "unavailable" && ["unsupported", "read_failed", "invalid_sample"].includes(value.reason) ? value : null;
}

function renderANEPower() {
  const t = (text) => globalThis.ContainerGUII18n?.translate(text) || text;
  const snapshot = anePowerSnapshot(state.aneSnapshot);
  const sampling = snapshot?.state === "sampling" || (!snapshot && state.aneStatus === "sampling");
  const ready = snapshot?.state === "ready";
  const reasons = {
    unsupported: "此系统暂不支持 ANE 功耗读取",
    read_failed: "暂时无法读取 ANE 指标",
    invalid_sample: "ANE 样本无效，等待重新采样"
  };
  elements.anePowerValue.textContent = ready ? `${snapshot.watts.toFixed(2)} W` : t(sampling ? "采样中" : "暂不可用");
  elements.anePowerStatus.textContent = t(ready ? `已更新 ${formatTime(snapshot.observedAt)}`
    : sampling ? "采样中" : reasons[snapshot?.reason] || "暂时无法读取 ANE 指标");
  elements.anePowerWindow.textContent = t(ready ? `采样窗口 ${snapshot.sampleSeconds.toFixed(1)} 秒`
    : sampling ? "等待两次有效采样" : "采样窗口 —");
  elements.aneUtilizationValue.textContent = t("不可用");
}

function resetANEPower() {
  state.aneRequestID += 1;
  state.aneController?.abort();
  state.aneController = null;
  state.aneSnapshot = null;
  state.aneStatus = "sampling";
  renderANEPower();
}

async function refreshANEPower() {
  if (document.visibilityState !== "visible" || state.activeView !== "containers" || state.aneController) return;
  const requestID = ++state.aneRequestID;
  const controller = new AbortController();
  state.aneController = controller;
  const timeout = setTimeout(() => controller.abort(), 4000);
  try {
    const value = await fetchJSON(ENDPOINTS.ane, { signal: controller.signal });
    if (requestID !== state.aneRequestID) return;
    state.aneSnapshot = anePowerSnapshot(value);
    state.aneStatus = state.aneSnapshot?.state || "error";
  } catch {
    if (requestID !== state.aneRequestID) return;
    state.aneSnapshot = null;
    state.aneStatus = "error";
  } finally {
    clearTimeout(timeout);
    if (requestID === state.aneRequestID) {
      state.aneController = null;
      renderANEPower();
    }
  }
}

function showListError(error) {
  elements.loadingState.hidden = true;
  elements.emptyState.hidden = true;
  elements.tableWrap.hidden = true;
  elements.errorState.hidden = false;
  const code = error.problem?.code ? `（${error.problem.code}）` : "";
  elements.errorState.textContent = `${error.message}${code}`;
}

function renderImages(snapshot) {
  state.images = snapshot.items;
  state.imagesLoaded = true;
  const totalPages = Math.max(1, Math.ceil(state.images.length / state.localImagePageSize));
  state.localImagePage = Math.min(Math.max(1, state.localImagePage), totalPages);
  elements.imageTableBody.replaceChildren();
  elements.localImageOptions.replaceChildren();
  for (const image of state.images) {
    const option = document.createElement("option");
    option.value = image.name;
    elements.localImageOptions.append(option);
  }
  const pageItems = ContainerGUIPagination.pageItems(
    state.images,
    state.localImagePage,
    state.localImagePageSize
  );
  for (const image of pageItems) {
    const row = document.createElement("tr");
    const nameCell = document.createElement("td");
    const name = document.createElement("span");
    name.className = "container-name";
    name.textContent = image.name;
    const identifier = document.createElement("code");
    identifier.textContent = image.id;
    name.append(identifier);
    nameCell.append(name);
    const digestCell = document.createElement("td");
    digestCell.className = "digest-cell";
    digestCell.title = image.digest;
    const digest = document.createElement("code");
    digest.textContent = image.digest;
    digestCell.append(digest);
    const platformsCell = document.createElement("td");
    platformsCell.textContent = image.platforms.length
      ? image.platforms.map((platform) => [platform.os, platform.architecture, platform.variant].filter(Boolean).join("/")).join("、")
      : "—";
    const sizeCell = document.createElement("td");
    sizeCell.textContent = formatBytes(image.sizeBytes);
    const timeCell = document.createElement("td");
    timeCell.textContent = formatTime(image.observedAt);
    const actionCell = document.createElement("td");
    const blockReason = imageDeletionBlockReason(image);
    if (blockReason) {
      const status = document.createElement("span");
      status.className = "quiet";
      status.textContent = blockReason;
      actionCell.append(status);
    } else {
      const deleteButton = document.createElement("button");
      deleteButton.type = "button";
      deleteButton.className = "button danger small";
      deleteButton.textContent = "删除镜像";
      deleteButton.setAttribute("aria-label", `删除镜像 ${image.name}`);
      deleteButton.disabled = state.imageSubmitting;
      deleteButton.addEventListener("click", () => deleteImage(image));
      actionCell.append(deleteButton);
    }
    row.append(nameCell, digestCell, platformsCell, sizeCell, timeCell, actionCell);
    elements.imageTableBody.append(row);
  }
  elements.imageLoadingState.hidden = true;
  elements.imageErrorState.hidden = true;
  elements.imageEmptyState.hidden = snapshot.items.length !== 0;
  elements.imageTableWrap.hidden = snapshot.items.length === 0;
  updateLocalImagePagination();
}

function updateLocalImagePagination() {
  const totalPages = Math.max(1, Math.ceil(state.images.length / state.localImagePageSize));
  elements.localImagePagination.hidden = state.images.length <= state.localImagePageSize;
  renderPaginationPageNumbers(
    elements.localImagePageNumbers,
    state.localImagePage,
    state.localImagePageSize,
    state.images.length,
    state.imageSubmitting,
    showLocalImagePage
  );
  elements.previousLocalImagesButton.disabled = state.imageSubmitting || state.localImagePage <= 1;
  elements.nextLocalImagesButton.disabled = state.imageSubmitting || state.localImagePage >= totalPages;
}

function showLocalImagePage(page) {
  state.localImagePage = page;
  renderImages({ items: state.images });
}

function imageDeletionBlockReason(image) {
  if (!state.containersLoaded) return "正在核对";
  if (isProtectedSystemImage(image.name)) return "系统镜像";
  return state.containers.some((container) => imageReferenceMatches(image, container.imageReference))
    ? "正在使用" : null;
}

function isProtectedSystemImage(reference) {
  return reference === "ghcr.io/apple/containerization/vminit"
    || reference.startsWith("ghcr.io/apple/containerization/vminit:")
    || reference.startsWith("ghcr.io/apple/containerization/vminit@");
}

function imageReferenceMatches(image, reference) {
  if (!reference) return false;
  if ([image.name, image.id, image.digest].includes(reference)) return true;
  const digestSeparator = reference.lastIndexOf("@");
  if (digestSeparator >= 0 && reference.slice(digestSeparator + 1) === image.digest) return true;
  return normalizedImageReference(image.name) === normalizedImageReference(reference);
}

function normalizedImageReference(reference) {
  if (reference.startsWith("sha256:")) return reference;
  if (!reference.includes("/")) return `docker.io/library/${reference}`;
  const firstComponent = reference.split("/", 1)[0];
  if (firstComponent.includes(".") || firstComponent.includes(":") || firstComponent === "localhost") {
    return reference;
  }
  return `docker.io/${reference}`;
}

function showImageError(error) {
  elements.imageLoadingState.hidden = true;
  elements.imageEmptyState.hidden = true;
  elements.imageTableWrap.hidden = true;
  elements.localImagePagination.hidden = true;
  elements.imageErrorState.hidden = false;
  elements.imageErrorState.textContent = formatProblem(error);
}

async function loadImages() {
  try {
    renderImages(await fetchJSON(ENDPOINTS.images));
    return true;
  } catch (error) {
    showImageError(error);
    return false;
  }
}

function setImagesExpanded(expanded) {
  const isExpanded = Boolean(expanded);
  const wasExpanded = elements.toggleImagesButton.getAttribute("aria-expanded") === "true";
  const label = isExpanded ? "收起本机镜像" : "展开本机镜像";
  elements.toggleImagesButton.setAttribute("aria-expanded", String(isExpanded));
  elements.toggleImagesButton.setAttribute("aria-label", label);
  elements.toggleImagesButton.title = label;
  if (wasExpanded === isExpanded) return;

  if (imagesCollapseTimer !== null) {
    window.clearTimeout(imagesCollapseTimer);
    imagesCollapseTimer = null;
  }
  if (prefersReducedMotion()) {
    elements.imageSectionBody.classList.toggle("is-collapsed", !isExpanded);
    elements.imageSectionBody.hidden = !isExpanded;
    return;
  }
  if (isExpanded) {
    elements.imageSectionBody.hidden = false;
    elements.imageSectionBody.classList.add("is-collapsed");
    window.requestAnimationFrame(() => {
      window.requestAnimationFrame(() => elements.imageSectionBody.classList.remove("is-collapsed"));
    });
  } else {
    elements.imageSectionBody.classList.add("is-collapsed");
    imagesCollapseTimer = window.setTimeout(() => {
      elements.imageSectionBody.hidden = true;
      imagesCollapseTimer = null;
    }, DISCLOSURE_DURATION_MS);
  }
}

function resetRemoteTags(message = "选择一个仓库查看可用标签。") {
  state.selectedRemoteRepository = null;
  state.remoteTags = [];
  state.remoteTagPage = 0;
  state.remoteTagPageSize = 10;
  state.remoteTagTotalCount = null;
  state.remoteTagHasMore = false;
  elements.remoteTagResults.replaceChildren();
  elements.remoteTagResults.setAttribute("aria-busy", "false");
  elements.remoteTagError.hidden = true;
  elements.remoteTagStatus.hidden = false;
  elements.remoteTagStatus.textContent = message;
  elements.remoteTagCount.textContent = "尚未选择仓库";
  elements.remoteTagPagination.hidden = true;
}

function resetRemoteRepositories(message = "输入条件后点击“搜索镜像”。") {
  state.remoteRepositories = [];
  state.remoteRepositoryPage = 0;
  state.remoteRepositoryPageSize = 10;
  state.remoteRepositoryTotalCount = null;
  state.remoteRepositoryHasMore = false;
  state.remoteSearchParameters = null;
  elements.remoteRepositoryResults.replaceChildren();
  elements.remoteRepositoryResults.setAttribute("aria-busy", "false");
  elements.remoteRepositoryError.hidden = true;
  elements.remoteRepositoryStatus.hidden = false;
  elements.remoteRepositoryStatus.textContent = message;
  elements.remoteRepositoryCount.textContent = "尚未搜索";
  elements.remoteRepositoryPagination.hidden = true;
  resetRemoteTags();
}

function renderPaginationPageNumbers(container, page, pageSize, totalCount, loading, loadPage) {
  container.replaceChildren();
  const totalPages = Number.isFinite(totalCount)
    ? ContainerGUIPagination.pageCount(totalCount, pageSize)
    : page;
  for (const token of ContainerGUIPagination.visiblePages(page, totalPages)) {
    if (token === "ellipsis") {
      const ellipsis = document.createElement("span");
      ellipsis.className = "pagination-ellipsis";
      ellipsis.textContent = "…";
      ellipsis.setAttribute("aria-hidden", "true");
      container.append(ellipsis);
      continue;
    }
    const button = document.createElement("button");
    button.type = "button";
    button.className = "pagination-page";
    button.textContent = String(token);
    button.setAttribute("aria-label", `第 ${token} 页`);
    if (token === page) button.setAttribute("aria-current", "page");
    button.disabled = loading;
    button.addEventListener("click", () => {
      if (token !== page) loadPage(token);
    });
    container.append(button);
  }
}

function updateRemoteRepositoryPagination() {
  const hasPage = state.remoteRepositoryPage > 0 && state.remoteRepositories.length > 0;
  elements.remoteRepositoryPagination.hidden = !hasPage;
  renderPaginationPageNumbers(
    elements.remoteRepositoryPageNumbers,
    state.remoteRepositoryPage,
    state.remoteRepositoryPageSize,
    state.remoteRepositoryTotalCount,
    state.remoteRepositoryLoading,
    loadRemoteRepositoryPage
  );
  elements.previousRepositoriesButton.disabled = state.remoteRepositoryLoading || state.remoteRepositoryPage <= 1;
  elements.nextRepositoriesButton.disabled = state.remoteRepositoryLoading || !state.remoteRepositoryHasMore;
}

function updateRemoteTagPagination() {
  const hasPage = state.remoteTagPage > 0 && state.remoteTags.length > 0;
  elements.remoteTagPagination.hidden = !hasPage;
  renderPaginationPageNumbers(
    elements.remoteTagPageNumbers,
    state.remoteTagPage,
    state.remoteTagPageSize,
    state.remoteTagTotalCount,
    state.remoteTagLoading,
    loadRemoteTagPage
  );
  elements.previousTagsButton.disabled = state.remoteTagLoading || state.remoteTagPage <= 1;
  elements.nextTagsButton.disabled = state.remoteTagLoading || !state.remoteTagHasMore;
}

function renderRemoteRepositories() {
  elements.remoteRepositoryResults.replaceChildren();
  for (const repository of state.remoteRepositories) {
    const card = document.createElement("article");
    card.className = `remote-result${state.selectedRemoteRepository?.reference === repository.reference ? " selected" : ""}`;
    const header = document.createElement("div");
    header.className = "remote-result-head";
    const title = document.createElement("div");
    title.className = "remote-result-title";
    const name = document.createElement("strong");
    name.textContent = repository.name;
    const reference = document.createElement("code");
    reference.textContent = repository.reference;
    title.append(name, reference);
    const button = document.createElement("button");
    button.type = "button";
    button.className = "button secondary small";
    button.textContent = "查看标签";
    button.setAttribute("aria-label", `查看 ${repository.reference} 的标签`);
    button.addEventListener("click", () => openRemoteRepository(repository));
    header.append(title, button);
    card.append(header);
    if (repository.description) {
      const description = document.createElement("p");
      description.textContent = repository.description;
      card.append(description);
    }
    const metadata = document.createElement("div");
    metadata.className = "remote-result-meta";
    const values = [
      repository.isOfficial ? "官方镜像" : null,
      Number.isFinite(repository.starCount) ? `★ ${repository.starCount.toLocaleString(globalThis.ContainerGUII18n?.locale())}` : null,
      Number.isFinite(repository.pullCount) ? `拉取 ${repository.pullCount.toLocaleString(globalThis.ContainerGUII18n?.locale())}` : null,
      repository.updatedAt ? `更新 ${formatTime(repository.updatedAt)}` : null
    ].filter(Boolean);
    for (const value of values) {
      const item = document.createElement("span");
      item.textContent = value;
      metadata.append(item);
    }
    if (values.length) card.append(metadata);
    elements.remoteRepositoryResults.append(card);
  }
  const count = state.remoteRepositories.length;
  elements.remoteRepositoryStatus.hidden = count !== 0;
  if (count === 0) elements.remoteRepositoryStatus.textContent = "没有找到匹配的远程镜像。";
  elements.remoteRepositoryCount.textContent = Number.isFinite(state.remoteRepositoryTotalCount)
    ? `本页 ${count} 条 · 共 ${state.remoteRepositoryTotalCount} 条` : `本页 ${count} 条`;
  updateRemoteRepositoryPagination();
}

function renderRemoteTags() {
  elements.remoteTagResults.replaceChildren();
  for (const tag of state.remoteTags) {
    const card = document.createElement("article");
    card.className = "remote-result";
    const header = document.createElement("div");
    header.className = "remote-result-head";
    const title = document.createElement("div");
    title.className = "remote-result-title";
    const name = document.createElement("strong");
    name.textContent = tag.name;
    const reference = document.createElement("code");
    reference.textContent = tag.reference;
    title.append(name, reference);
    const button = document.createElement("button");
    button.type = "button";
    button.className = "button small";
    button.textContent = "选择标签";
    button.setAttribute("aria-label", `选择镜像标签 ${tag.name}`);
    button.addEventListener("click", () => selectRemoteTag(tag));
    header.append(title, button);
    card.append(header);
    const metadata = document.createElement("div");
    metadata.className = "remote-result-meta";
    for (const value of [
      tag.digest ? `摘要 ${tag.digest}` : null,
      Number.isFinite(tag.sizeBytes) ? formatBytes(tag.sizeBytes) : null,
      tag.updatedAt ? `更新 ${formatTime(tag.updatedAt)}` : null
    ].filter(Boolean)) {
      const item = document.createElement("span");
      item.textContent = value;
      metadata.append(item);
    }
    if (metadata.childElementCount) card.append(metadata);
    elements.remoteTagResults.append(card);
  }
  const count = state.remoteTags.length;
  elements.remoteTagStatus.hidden = count !== 0;
  if (count === 0) elements.remoteTagStatus.textContent = "该仓库当前没有可选择的标签。";
  elements.remoteTagCount.textContent = Number.isFinite(state.remoteTagTotalCount)
    ? `本页 ${count} 条 · 共 ${state.remoteTagTotalCount} 条` : `本页 ${count} 条`;
  updateRemoteTagPagination();
}

async function loadRemoteRepositoryPage(page) {
  if (!state.remoteSearchParameters || state.remoteRepositoryLoading) return;
  state.remoteRepositoryLoading = true;
  elements.searchRemoteRepositoriesButton.disabled = true;
  elements.remoteRepositoryResults.setAttribute("aria-busy", "true");
  updateRemoteRepositoryPagination();
  elements.remoteRepositoryError.hidden = true;
  if (page === 1) {
    elements.remoteRepositoryStatus.hidden = false;
    elements.remoteRepositoryStatus.textContent = "正在搜索远程镜像…";
  }
  try {
    const parameters = new URLSearchParams({ ...state.remoteSearchParameters, page: String(page) });
    const result = await fetchJSON(`${ENDPOINTS.registryRepositories}?${parameters}`);
    state.remoteRepositories = result.items || [];
    state.remoteRepositoryPage = result.page;
    state.remoteRepositoryPageSize = Number.isFinite(result.pageSize) ? result.pageSize : 10;
    state.remoteRepositoryTotalCount = Number.isFinite(result.totalCount) ? result.totalCount : null;
    state.remoteRepositoryHasMore = Boolean(result.hasNextPage) && result.page < 500;
    renderRemoteRepositories();
  } catch (error) {
    elements.remoteRepositoryStatus.hidden = true;
    elements.remoteRepositoryError.hidden = false;
    elements.remoteRepositoryError.textContent = formatProblem(error);
  } finally {
    state.remoteRepositoryLoading = false;
    elements.searchRemoteRepositoriesButton.disabled = false;
    elements.remoteRepositoryResults.setAttribute("aria-busy", "false");
    updateRemoteRepositoryPagination();
  }
}

async function loadRemoteTagPage(page) {
  const repository = state.selectedRemoteRepository;
  if (!repository || state.remoteTagLoading) return;
  state.remoteTagLoading = true;
  elements.remoteTagResults.setAttribute("aria-busy", "true");
  updateRemoteTagPagination();
  elements.remoteTagError.hidden = true;
  if (page === 1) {
    elements.remoteTagStatus.hidden = false;
    elements.remoteTagStatus.textContent = "正在读取镜像标签…";
  }
  try {
    const parameters = new URLSearchParams({
      registry: repository.registry,
      repository: repository.repository,
      page: String(page)
    });
    const result = await fetchJSON(`${ENDPOINTS.registryTags}?${parameters}`);
    state.remoteTags = result.items || [];
    state.remoteTagPage = result.page;
    state.remoteTagPageSize = Number.isFinite(result.pageSize) ? result.pageSize : 10;
    state.remoteTagTotalCount = Number.isFinite(result.totalCount) ? result.totalCount : null;
    state.remoteTagHasMore = Boolean(result.hasNextPage) && result.page < 500;
    renderRemoteTags();
  } catch (error) {
    elements.remoteTagStatus.hidden = true;
    elements.remoteTagError.hidden = false;
    elements.remoteTagError.textContent = formatProblem(error);
  } finally {
    state.remoteTagLoading = false;
    elements.remoteTagResults.setAttribute("aria-busy", "false");
    updateRemoteTagPagination();
  }
}

async function searchRemoteRepositories(event) {
  event.preventDefault();
  if (state.remoteRepositoryLoading) return;
  const query = elements.remoteSearchQuery.value.trim();
  if (!query) {
    elements.remoteRepositoryStatus.textContent = "请输入 Docker Hub 搜索关键词。";
    elements.remoteSearchQuery.focus();
    return;
  }
  const parameters = { registry: "dockerHub", query };
  resetRemoteRepositories("正在搜索远程镜像…");
  state.remoteSearchParameters = parameters;
  await loadRemoteRepositoryPage(1);
}

function showPreviousRemoteRepositories() {
  if (state.remoteRepositoryPage > 1) loadRemoteRepositoryPage(state.remoteRepositoryPage - 1);
}

function showNextRemoteRepositories() {
  if (state.remoteRepositoryHasMore) loadRemoteRepositoryPage(state.remoteRepositoryPage + 1);
}

function openRemoteRepository(repository) {
  resetRemoteTags("正在读取镜像标签…");
  state.selectedRemoteRepository = repository;
  renderRemoteRepositories();
  loadRemoteTagPage(1);
}

function showPreviousRemoteTags() {
  if (state.remoteTagPage > 1) loadRemoteTagPage(state.remoteTagPage - 1);
}

function showNextRemoteTags() {
  if (state.remoteTagHasMore) loadRemoteTagPage(state.remoteTagPage + 1);
}

function selectRemoteTag(tag) {
  elements.pullImageRegistry.value = state.selectedRemoteRepository.registry;
  elements.pullImageReference.value = tag.reference;
  clearPullImageErrors();
  updatePullRegistryHint();
  elements.pullFormStatus.textContent = `已选择标签 ${tag.name}；确认后再开始拉取。`;
  openDialog(elements.pullImageDialog, elements.pullImageReference);
}

async function refreshDashboard({ announce = false } = {}) {
  if (state.activeView === "containers") void refreshANEPower();
  if (state.refreshing) return;
  state.metricsStatus = "loading";
  state.containersLoaded = false;
  setBusy(true);
  if (state.containers.length === 0) elements.loadingState.hidden = false;
  const metricsResultPromise = Promise.allSettled([
    fetchJSON(ENDPOINTS.metrics)
  ]).then(([result]) => result);
  const imagesPromise = loadImages();
  const [healthResult, listResult] = await Promise.allSettled([
    fetchJSON(ENDPOINTS.health),
    fetchJSON(ENDPOINTS.containers)
  ]);
  if (healthResult.status === "fulfilled") renderHealth(healthResult.value);
  else {
    state.systemHealth = null;
    renderSystemStart();
    elements.healthCard.setAttribute("aria-busy", "false");
    elements.healthCard.dataset.state = "unavailable";
    elements.healthCard.querySelector(".status-dot").className = "status-dot unavailable";
    elements.healthLabel.textContent = "连接失败";
    elements.healthDetail.textContent = healthResult.reason.message;
    elements.healthLabel.title = healthResult.reason.message;
  }
  if (listResult.status === "fulfilled") {
    state.containers = listResult.value.items;
    state.containersLoaded = true;
    updateStatistics(listResult.value);
    renderContainers();
    if (state.selectedID && state.containers.some((item) => item.id === state.selectedID)) {
      loadDetail(state.selectedID, { quiet: true });
    }
    if (announce) showToast("状态已从 CLI 刷新");
  } else {
    showListError(listResult.reason);
  }
  const metricsResult = await metricsResultPromise;
  if (metricsResult.status === "fulfilled") {
    state.metricsSnapshot = metricsResult.value;
    state.metricsByID = new Map(
      metricsResult.value.items.map((metric) => [metric.containerId, metric])
    );
    state.metricsStatus = "ready";
  } else {
    state.metricsSnapshot = null;
    state.metricsByID = new Map();
    state.metricsStatus = "error";
  }
  renderHostUsage();
  if (listResult.status === "fulfilled") renderContainers();
  if (state.selectedDetail) renderFacts(state.selectedDetail.summary);
  const imagesAvailable = await imagesPromise;
  if (imagesAvailable) renderImages({ items: state.images });
  setBusy(false);
  document.documentElement.dataset.containerGui = "ready";
}

async function loadDetail(id, { quiet = false } = {}) {
  globalThis.ContainerGUIOdooEditor?.syncTarget(id);
  state.detailController?.abort();
  const controller = new AbortController();
  state.detailController = controller;
  const shouldReveal = elements.detailContent.hidden || state.selectedID !== id;
  if (state.selectedID !== id) {
    stopFollowingLogs();
    state.selectedDetail = null;
    elements.detailFacts.replaceChildren();
    elements.detailExtraFacts.replaceChildren();
    elements.containerActions.replaceChildren();
    elements.detailState.hidden = true;
    elements.sshConnectionPanel.hidden = true;
    elements.operationStatus.hidden = true;
    elements.rawDetail.textContent = "";
    setLogOutput("");
    elements.logStatus.textContent = "尚未读取";
    elements.loadLogsButton.disabled = true;
    elements.followLogsButton.disabled = true;
  }
  state.selectedID = id;
  globalThis.ContainerGUIAILogs?.setContainer(id);
  if (shouldReveal) revealDetailContent();
  syncDetailButtons();
  if (!quiet) elements.detailTitle.textContent = "正在读取…";
  elements.detailPanel.setAttribute("aria-busy", "true");
  try {
    const detail = await fetchJSON(`${ENDPOINTS.containers}/${encodeURIComponent(id)}`, { signal: controller.signal });
    if (controller.signal.aborted) return;
    elements.detailTitle.textContent = detail.summary.displayName;
    state.selectedDetail = detail;
    renderFacts(detail.summary);
    renderSSHStatus(null, detail.summary);
    elements.rawDetail.textContent = JSON.stringify(detail.raw, null, 2);
    renderActions(detail.summary);
    if (!quiet && window.matchMedia("(max-width: 900px)").matches) {
      elements.detailPanel.scrollIntoView({ behavior: prefersReducedMotion() ? "instant" : "smooth", block: "start" });
    }
    elements.loadLogsButton.disabled = false;
    elements.followLogsButton.disabled = false;
    await loadSSHStatus(id, { signal: controller.signal });
  } catch (error) {
    if (!controller.signal.aborted) {
      elements.detailTitle.textContent = "详情读取失败";
      elements.sshConnectionPanel.hidden = true;
      elements.detailFacts.replaceChildren();
      const message = document.createElement("dd");
      message.textContent = error.message;
      elements.detailFacts.append(message);
    }
  } finally {
    if (!controller.signal.aborted) elements.detailPanel.setAttribute("aria-busy", "false");
  }
}

const sshStateLabels = {
  notConfigured: "未配置",
  stopped: "容器已停止",
  initializing: "初始化中",
  ready: "可连接",
  failed: "启动失败"
};

function renderSSHStatus(status, summary = state.selectedDetail?.summary) {
  const connection = status?.connection || summary?.ssh;
  if (!connection) {
    state.selectedSSHStatus = null;
    elements.sshConnectionPanel.hidden = true;
    return;
  }
  const pendingState = summary?.state === "running" ? "initializing"
    : summary?.state === "error" ? "failed" : "stopped";
  const currentState = status?.state || pendingState;
  const command = connection.connectionCommand
    || `ssh -p ${connection.hostPort} ${connection.username}@127.0.0.1`;
  state.selectedSSHStatus = status;
  elements.sshConnectionPanel.hidden = false;
  elements.sshConnectionPanel.dataset.state = currentState;
  elements.sshStatusLabel.textContent = sshStateLabels[currentState] || "状态未知";
  elements.sshConnectionCommand.textContent = command;
  elements.copySSHCommandButton.disabled = !command;
}

async function loadSSHStatus(id, { signal } = {}) {
  const summary = state.selectedDetail?.summary;
  if (!summary?.ssh || state.selectedID !== id) {
    renderSSHStatus(null, summary);
    return;
  }
  try {
    const status = await fetchJSON(
      `${ENDPOINTS.containers}/${encodeURIComponent(id)}/ssh`,
      { signal }
    );
    if (!signal?.aborted && state.selectedID === id) renderSSHStatus(status, summary);
  } catch (error) {
    if (!signal?.aborted && state.selectedID === id) {
      renderSSHStatus({ state: "failed", connection: summary.ssh }, summary);
      elements.sshStatusLabel.textContent = "状态读取失败";
    }
  }
}

async function copySSHCommand() {
  const command = elements.sshConnectionCommand.textContent.trim();
  if (!command) return;
  try {
    await navigator.clipboard.writeText(command);
    showToast("SSH 连接命令已复制");
  } catch {
    showToast("无法自动复制，请手动选择命令");
  }
}

function renderFacts(summary) {
  elements.detailFacts.replaceChildren();
  elements.detailExtraFacts.replaceChildren();
  elements.detailState.hidden = false;
  elements.detailState.className = `pill ${summary.state}`;
  elements.detailState.textContent = stateLabels[summary.state] || stateLabels.unknown;
  const cpu = cpuDisplay(summary);
  const memory = memoryDisplay(summary);
  const storage = storageDisplay(summary);
  const essentials = [
    ["镜像", shortImageReference(summary.imageReference)],
    ["CPU 配置", Number.isInteger(summary.cpuCount) && summary.cpuCount > 0 ? `${summary.cpuCount} 核` : "—"],
    ["内存", memory.detail || memory.value],
    ["存储", storage.detail || storage.value],
    ["IPv4", summary.ipv4Address || "—"],
    ["端口映射（本机 → 容器）", portMappingsText(summary)]
  ];
  if (summary.volumeMounts?.length) essentials.push(["数据卷", summary.volumeMounts.map((mount) => mount.name).join(", ")]);
  if (Object.keys(summary.labels || {}).length) {
    essentials.push(["标签", Object.entries(summary.labels).map(([key, value]) => key + "=" + value).join("\n")]);
  }
  const facts = [
    ["完整标识", summary.id], ["状态", stateLabels[summary.state] || stateLabels.unknown],
    ["原始状态", summary.rawState || "—"], ["镜像", summary.imageReference || "—"],
    ["CPU 使用率", [cpu.value, cpu.detail].filter(Boolean).join(" · ")],
    ["内存使用", [memory.value, memory.detail].filter(Boolean).join(" · ")],
    ["根文件系统", [storage.value, storage.detail].filter(Boolean).join(" · ")],
    ["IPv4", summary.ipv4Address || "—"], ["IPv6", summary.ipv6Address || "—"],
    ["创建时间", summary.createdAt ? formatTime(summary.createdAt) : "—"],
    ["读取时间", formatTime(summary.observedAt)]
  ];
  for (const [target, entries] of [[elements.detailFacts, essentials], [elements.detailExtraFacts, facts]]) {
    for (const [label, value] of entries) {
      const term = document.createElement("dt");
      term.textContent = label;
      const description = document.createElement("dd");
      description.textContent = value;
      if (label === "标签" || label === "端口映射（本机 → 容器）") description.className = "container-ports";
      target.append(term, description);
    }
  }
}

function renderActions(summary) {
  elements.containerActions.replaceChildren();
  const button = document.createElement("button");
  button.type = "button";
  button.className = summary.state === "running" ? "button danger" : "button";
  button.disabled = state.submitting;
  if (summary.state === "running") {
    const restartButton = document.createElement("button");
    restartButton.type = "button";
    restartButton.className = "button secondary";
    restartButton.textContent = "重启容器";
    restartButton.disabled = state.submitting;
    restartButton.addEventListener("click", () => restartContainer(summary));
    const cleanButton = document.createElement("button");
    cleanButton.type = "button";
    cleanButton.className = "button secondary";
    cleanButton.textContent = "回收空闲空间";
    cleanButton.disabled = state.submitting;
    cleanButton.addEventListener("click", () => cleanContainer(summary));
    elements.containerActions.append(cleanButton, restartButton);
    button.textContent = "正常停止";
    button.addEventListener("click", () => stopContainer(summary));
  } else if (["stopped", "created"].includes(summary.state)) {
    button.textContent = "启动容器";
    button.addEventListener("click", () => startContainer(summary));
  } else {
    button.textContent = "当前状态不可操作";
    button.disabled = true;
  }
  elements.containerActions.append(button);
  if (globalThis.ContainerGUIOdooEditor) {
    const databaseButton = document.createElement("button");
    databaseButton.type = "button";
    databaseButton.className = "button secondary";
    databaseButton.textContent = "连接配置";
    databaseButton.disabled = state.submitting;
    databaseButton.addEventListener("click", () => globalThis.ContainerGUIOdooEditor?.open(summary.id));
    elements.containerActions.append(databaseButton);
  }
  if (["stopped", "created"].includes(summary.state)) {
    const deleteButton = document.createElement("button");
    deleteButton.type = "button";
    deleteButton.className = "button danger";
    deleteButton.textContent = "删除容器";
    deleteButton.disabled = state.submitting;
    deleteButton.addEventListener("click", () => deleteContainer(summary));
    elements.containerActions.append(deleteButton);
  }
}

function closeDetail() {
  globalThis.ContainerGUIOdooEditor?.close();
  const selectedID = state.selectedID;
  const returnFocus = elements.detailPanel.contains(document.activeElement);
  state.detailController?.abort();
  stopFollowingLogs("已停止跟随");
  state.selectedID = null;
  globalThis.ContainerGUIAILogs?.setContainer(null);
  state.selectedDetail = null;
  state.selectedSSHStatus = null;
  syncDetailButtons();
  if (returnFocus) {
    const trigger = [...elements.containerRows.querySelectorAll("[data-detail-id]")].find((button) => button.dataset.detailId === selectedID);
    (trigger || elements.searchInput).focus({ preventScroll: true });
  }
  elements.sshConnectionPanel.hidden = true;
  if (detailRevealTimer !== null) {
    window.clearTimeout(detailRevealTimer);
    detailRevealTimer = null;
  }
  elements.detailPanel.classList.remove("is-detail-transitioning");
  const finish = () => {
    detailCloseTimer = null;
    elements.detailContent.classList.remove("is-closing", "is-revealing");
    elements.detailContent.hidden = true;
    elements.detailPlaceholder.hidden = false;
    if (!prefersReducedMotion()) {
      elements.detailPlaceholder.classList.remove("is-revealing");
      void elements.detailPlaceholder.offsetWidth;
      elements.detailPlaceholder.classList.add("is-revealing");
    }
  };
  if (detailCloseTimer !== null) window.clearTimeout(detailCloseTimer);
  if (prefersReducedMotion() || elements.detailContent.hidden) {
    finish();
  } else {
    elements.detailContent.classList.remove("is-revealing");
    elements.detailContent.classList.add("is-closing");
    detailCloseTimer = window.setTimeout(finish, PANE_EXIT_DURATION_MS);
  }
}

async function startContainer(summary, statusElement = elements.operationStatus) {
  const confirmed = await requestConfirmation(
    "启动容器",
    `将启动“${summary.displayName}”，完成后会重新读取 CLI 状态。`,
    summary.id,
    "确认启动",
    false
  );
  if (confirmed) await submitContainerOperation("start", summary.id, {}, statusElement);
}

async function stopContainer(summary, statusElement = elements.operationStatus) {
  const confirmed = await requestConfirmation(
    "正常停止容器",
    "将发送正常停止请求并等待最多 10 秒，不会使用 --all 或 --force。",
    summary.id,
    "确认停止",
    true
  );
  if (confirmed) {
    await submitContainerOperation("stop", summary.id, { confirmationTarget: summary.id }, statusElement);
  }
}

async function cleanContainer(summary) {
  const confirmed = await requestConfirmation(
    "回收空闲空间",
    "对该容器的可写根文件系统及可写块设备挂载执行 TRIM。保留文件和数据卷，实际释放量取决于空闲块。",
    summary.id,
    "确认回收",
    false
  );
  if (confirmed) await submitContainerOperation("clean", summary.id, { confirmationTarget: summary.id });
}

async function restartContainer(summary) {
  const confirmed = await requestConfirmation(
    "重启容器",
    `将正常停止“${summary.displayName}”并重新启动，期间服务会短暂中断。`,
    summary.id,
    "确认重启",
    false
  );
  if (confirmed) {
    await submitContainerOperation("restart", summary.id, { confirmationTarget: summary.id });
  }
}

async function deleteContainer(summary) {
  const confirmed = await requestConfirmation(
    "删除容器",
    "删除后无法恢复；只会删除当前已停止的精确目标，不会使用 --all 或 --force。",
    summary.id,
    "确认删除",
    true
  );
  if (confirmed) {
    await submitContainerOperation("delete", summary.id, { confirmationTarget: summary.id });
  }
}

async function deleteImage(image) {
  const confirmed = await requestConfirmation(
    "删除镜像",
    "删除后无法恢复；只会删除当前精确镜像，不会使用 --all 或 --force。",
    image.name,
    "确认删除镜像",
    true
  );
  if (confirmed) await submitImageDelete(image);
}

async function submitImageDelete(image) {
  if (state.imageSubmitting) return;
  setImagesExpanded(true);
  state.imageSubmitting = true;
  if (state.imagesLoaded) renderImages({ items: state.images });
  showOperationStatus("正在提交镜像删除…", false, elements.imageOperationStatus);
  try {
    const operation = await fetchJSON(ENDPOINTS.imageDelete, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Idempotency-Key": crypto.randomUUID()
      },
      body: JSON.stringify({ reference: image.name, confirmationTarget: image.name })
    });
    await pollOperation(operation.id, elements.imageOperationStatus);
  } catch (error) {
    showOperationStatus(formatProblem(error), true, elements.imageOperationStatus);
  } finally {
    state.imageSubmitting = false;
    if (state.imagesLoaded) renderImages({ items: state.images });
  }
}

function requestConfirmation(title, message, target, confirmLabel, destructive) {
  elements.confirmTitle.textContent = title;
  elements.confirmMessage.textContent = message;
  elements.confirmTarget.textContent = target;
  elements.confirmActionButton.textContent = confirmLabel;
  elements.confirmActionButton.className = destructive ? "button danger" : "button";
  elements.confirmDialog.returnValue = "";
  openDialog(elements.confirmDialog);
  return new Promise((resolve) => {
    elements.confirmDialog.addEventListener("close", () => {
      resolve(elements.confirmDialog.returnValue === "confirm");
    }, { once: true });
  });
}

async function submitContainerOperation(action, id, body, statusElement = elements.operationStatus) {
  if (state.submitting) return;
  state.submitting = true;
  for (const button of elements.containerRows.querySelectorAll("[data-container-action]")) button.disabled = true;
  if (state.selectedDetail) renderActions(state.selectedDetail.summary);
  showOperationStatus("正在提交操作…", false, statusElement);
  try {
    const operation = await fetchJSON(
      `${ENDPOINTS.containers}/${encodeURIComponent(id)}/${action}`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Idempotency-Key": crypto.randomUUID()
        },
        body: JSON.stringify(body)
      }
    );
    const completed = await pollOperation(operation.id, statusElement);
    if (action === "delete" && completed.readback?.targetAbsent === true) closeDetail();
  } catch (error) {
    showOperationStatus(formatProblem(error), true, statusElement);
    if (action === "restart") await refreshDashboard();
  } finally {
    state.submitting = false;
    for (const button of elements.containerRows.querySelectorAll("[data-container-action]")) button.disabled = false;
    if (state.selectedDetail) renderActions(state.selectedDetail.summary);
  }
}

async function pollOperation(id, statusElement = elements.operationStatus) {
  const labels = {
    queued: "已排队", running: "正在执行 CLI 命令", verifying: "正在重新读取状态",
    succeeded: "已验证完成", failed: "操作失败", cancelled: "操作已取消"
  };
  for (let attempt = 0; attempt < 120; attempt += 1) {
    const operation = await fetchJSON(`${ENDPOINTS.operations}${encodeURIComponent(id)}`);
    showOperationStatus(labels[operation.state] || operation.state, operation.state === "failed", statusElement);
    if (statusElement === elements.imageOperationStatus) renderImagePullProgress(operation);
    if (["succeeded", "failed", "cancelled"].includes(operation.state)) {
      if (operation.state !== "succeeded") {
        throw Object.assign(new Error(operation.error?.message || labels[operation.state]), { problem: operation.error });
      }
      showToast("操作已完成并通过 CLI 回读验证");
      await refreshDashboard();
      return operation;
    }
    await new Promise((resolve) => window.setTimeout(resolve, 500));
  }
  throw new Error("操作仍在进行，请稍后刷新查看。");
}

function renderImagePullProgress(operation) {
  if (operation.kind !== "pullImage") {
    elements.imagePullProgress.hidden = true;
    return;
  }
  const phaseLabels = {
    fetching: "正在下载镜像层",
    unpacking: "正在解压镜像",
    verifying: "正在验证本机镜像"
  };
  const terminalLabels = {
    succeeded: "镜像拉取完成",
    failed: "镜像拉取失败",
    cancelled: "镜像拉取已取消"
  };
  const progress = operation.progress;
  const percent = Number.isInteger(progress?.percentComplete)
    ? Math.min(Math.max(progress.percentComplete, 0), 100)
    : null;
  elements.imagePullProgress.hidden = false;
  elements.imagePullProgressLabel.textContent = terminalLabels[operation.state]
    || phaseLabels[progress?.phase]
    || (operation.state === "queued" ? "等待开始拉取" : "正在准备镜像拉取");
  if (percent === null) {
    elements.imagePullProgressBar.removeAttribute("value");
    elements.imagePullProgressValue.textContent = "等待进度";
  } else {
    elements.imagePullProgressBar.value = percent;
    elements.imagePullProgressValue.textContent = `${percent}%`;
  }
}

function showOperationStatus(message, isError = false, target = elements.operationStatus) {
  target.hidden = false;
  target.className = `operation-status${target === elements.imageOperationStatus ? " resource-status" : target === elements.workspaceOperationStatus ? " workspace-status" : ""}${isError ? " error" : ""}`;
  target.textContent = message;
}

function openPullImageDialog() {
  clearPullImageErrors();
  elements.pullFormStatus.textContent = "";
  updatePullRegistryHint();
  openDialog(elements.pullImageDialog, elements.pullImageReference);
}

function clearPullImageErrors() {
  elements.pullRegistryError.textContent = "";
  elements.pullReferenceError.textContent = "";
  elements.pullPlatformError.textContent = "";
  elements.pullImageRegistry.removeAttribute("aria-invalid");
  elements.pullImageReference.removeAttribute("aria-invalid");
  elements.pullImagePlatform.removeAttribute("aria-invalid");
}

function renderPullImageErrors(problem) {
  const targets = {
    registry: [elements.pullImageRegistry, elements.pullRegistryError],
    reference: [elements.pullImageReference, elements.pullReferenceError],
    platform: [elements.pullImagePlatform, elements.pullPlatformError]
  };
  for (const error of problem?.fieldErrors || []) {
    const target = targets[error.field];
    if (!target) continue;
    target[0].setAttribute("aria-invalid", "true");
    target[1].textContent = error.message;
  }
}

function isRegistryQualified(reference) {
  const slash = reference.indexOf("/");
  if (slash < 1) return false;
  const firstSegment = reference.slice(0, slash);
  return firstSegment === "localhost" || firstSegment.includes(".") || firstSegment.includes(":");
}

function resolveImageReference(reference, registry) {
  if (!registry) return reference;
  if (registry !== "dockerHub") return null;
  const host = "docker.io/";
  if (reference.startsWith(host)) return reference;
  if (isRegistryQualified(reference)) return null;
  if (registry === "dockerHub" && !reference.includes("/")) {
    return `docker.io/library/${reference}`;
  }
  return `${host}${reference}`;
}

function updatePullRegistryHint() {
  const placeholders = { dockerHub: "postgres:latest 或 owner/image:tag" };
  elements.pullImageReference.placeholder = placeholders[elements.pullImageRegistry.value]
    || "registry.example.com/owner/image:tag";
}

function validateImagePull(reference, platform, registry) {
  const errors = [];
  if (!/^[A-Za-z0-9][A-Za-z0-9._:/@-]{0,511}$/.test(reference)) {
    errors.push({ field: "reference", message: "镜像引用格式无效" });
  }
  if (registry && registry !== "dockerHub") {
    errors.push({ field: "registry", message: "镜像仓库无效" });
  } else if (reference && resolveImageReference(reference, registry) === null) {
    errors.push({ field: "registry", message: "镜像地址与所选仓库不一致" });
  }
  if (platform && !/^linux\/(arm64|amd64)(\/[A-Za-z0-9._-]+)?$/.test(platform)) {
    errors.push({ field: "platform", message: "目标架构必须为 Linux ARM64 或 AMD64" });
  }
  return errors;
}

async function submitImagePull(event) {
  event.preventDefault();
  if (state.imageSubmitting) return;
  clearPullImageErrors();
  const registry = elements.pullImageRegistry.value;
  const platform = elements.pullImagePlatform.value;
  const reference = elements.pullImageReference.value.trim();
  const body = { reference };
  if (platform) body.platform = platform;
  const fieldErrors = validateImagePull(reference, platform, registry);
  if (fieldErrors.length) {
    renderPullImageErrors({ fieldErrors });
    elements.pullFormStatus.textContent = "请修正标出的字段。";
    return;
  }
  const resolvedReference = resolveImageReference(reference, registry);
  body.reference = resolvedReference;
  setImagesExpanded(true);
  state.imageSubmitting = true;
  elements.submitPullImageButton.disabled = true;
  elements.pullFormStatus.textContent = "正在提交拉取操作…";
  renderImagePullProgress({ kind: "pullImage", state: "queued", progress: null });
  try {
    const operation = await fetchJSON(ENDPOINTS.imagePull, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Idempotency-Key": crypto.randomUUID()
      },
      body: JSON.stringify(body)
    });
    closeDialog(elements.pullImageDialog);
    window.location.hash = "images";
    showOperationStatus("镜像拉取已排队", false, elements.imageOperationStatus);
    await pollOperation(operation.id, elements.imageOperationStatus);
  } catch (error) {
    renderPullImageErrors(error.problem);
    elements.pullFormStatus.textContent = formatProblem(error);
    showOperationStatus(formatProblem(error), true, elements.imageOperationStatus);
  } finally {
    state.imageSubmitting = false;
    elements.submitPullImageButton.disabled = false;
  }
}

function openCreateContainerDialog() {
  clearCreateErrors();
  elements.createFormStatus.textContent = "";
  updateImageSpecificCreateFields();
  updateSSHFields();
  openDialog(elements.createContainerDialog, elements.createName);
}

const createFieldTargets = {
  name: [elements.createName, elements.createNameError],
  image: [elements.createImage, elements.createImageError],
  cpus: [elements.createCPUs, elements.createCPUsError],
  memoryMiB: [elements.createMemory, elements.createMemoryError],
  ports: [elements.createPorts, elements.createPortsError],
  environment: [elements.createEnvironment, elements.createEnvironmentError],
  arguments: [elements.createArguments, elements.createArgumentsError],
  "sharedDirectory.hostPath": [elements.createSharedHostPath, elements.createSharedHostPathError],
  "sharedDirectory.containerPath": [elements.createSharedContainerPath, elements.createSharedContainerPathError],
  odooDatabase: [elements.createOdooDatabaseHost, elements.createOdooDatabaseHostError],
  "odooDatabase.host": [elements.createOdooDatabaseHost, elements.createOdooDatabaseHostError],
  "odooDatabase.port": [elements.createOdooDatabasePort, elements.createOdooDatabasePortError],
  "ssh.hostPort": [elements.createSSHHostPort, elements.createSSHHostPortError],
  "ssh.username": [elements.createSSHUsername, elements.createSSHUsernameError],
  "ssh.publicKey": [elements.createSSHPublicKey, elements.createSSHPublicKeyError]
};

function clearCreateErrors() {
  for (const [input, error] of Object.values(createFieldTargets)) {
    input.removeAttribute("aria-invalid");
    error.textContent = "";
  }
}

function renderCreateErrors(fieldErrors) {
  for (const [field, message] of Object.entries(fieldErrors)) {
    const target = createFieldTargets[field];
    if (!target) continue;
    target[0].setAttribute("aria-invalid", "true");
    target[1].textContent = message;
  }
}

function parsePortLines(value) {
  const mappings = [];
  for (const line of value.split(/\r?\n/).map((item) => item.trim()).filter(Boolean)) {
    const match = /^(\d{1,5}):(\d{1,5})(?:\/(tcp|udp))?$/.exec(line);
    if (!match) throw new Error("端口格式必须为 主机端口:容器端口[/tcp|udp]");
    const hostPort = Number(match[1]);
    const containerPort = Number(match[2]);
    if (hostPort > 0 && hostPort < 1024) {
      throw new Error("主机端口必须使用 1024...65535；1024 以下需要 root 权限");
    }
    if (hostPort < 1 || hostPort > 65535 || containerPort < 1 || containerPort > 65535) {
      throw new Error("端口必须在 1...65535 之间");
    }
    mappings.push({ hostPort, containerPort, protocol: match[3] || "tcp" });
  }
  if (new Set(mappings.map((mapping) => mapping.hostPort)).size !== mappings.length) {
    throw new Error("主机端口不能重复");
  }
  return mappings;
}

function parseEnvironmentLines(value) {
  const entries = [];
  for (const line of value.split(/\r?\n/).filter((item) => item.length > 0)) {
    const separator = line.indexOf("=");
    if (separator < 1) throw new Error("环境变量格式必须为 KEY=value");
    const name = line.slice(0, separator).trim();
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(name)) throw new Error("环境变量名称格式无效");
    entries.push({ name, value: line.slice(separator + 1) });
  }
  if (new Set(entries.map((entry) => entry.name)).size !== entries.length) {
    throw new Error("环境变量名称不能重复");
  }
  return entries;
}

function updateImageSpecificCreateFields() {
  const mode = ContainerGUIOdooCreateForm.createFormMode(elements.createImage.value.trim());
  const wasOdoo = elements.createSharedDirectorySection.dataset.odooMode === "true";
  if (mode.isOdoo && !wasOdoo) {
    elements.createSharedDirectorySection.dataset.genericContainerPath =
      elements.createSharedContainerPath.value.trim() || "/workspace";
  }
  if (mode.isOdoo) {
    elements.createSharedContainerPath.value = mode.containerPath;
  } else if (wasOdoo) {
    elements.createSharedContainerPath.value =
      elements.createSharedDirectorySection.dataset.genericContainerPath || mode.containerPath;
  } else if (!elements.createSharedContainerPath.value.trim()) {
    elements.createSharedContainerPath.value = mode.containerPath;
  }
  elements.createSharedDirectorySection.dataset.odooMode = String(mode.isOdoo);
  elements.createSharedDirectoryLabel.textContent = mode.directoryLabel;
  elements.createSharedDirectoryHelp.textContent = mode.directoryHelp;
  elements.createSharedContainerPath.readOnly = mode.targetReadOnly;
  elements.createOdooDatabaseFields.hidden = !mode.showDatabase;
  elements.createOdooDatabaseHost.disabled = !mode.showDatabase;
  elements.createOdooDatabasePort.disabled = !mode.showDatabase;
}

function isSafeAbsoluteMountPath(path) {
  return path.length <= 4096 && path.startsWith("/") && path !== "/"
    && !/[\0\r\n,]/.test(path)
    && !path.split("/").some((component) => component === "." || component === "..");
}

function isValidOdooDatabaseHost(host) {
  return host.length >= 1 && host.length <= 255
    && /[A-Za-z0-9]/.test(host)
    && /^[A-Za-z0-9._:-]+$/.test(host);
}

function validateSSHPublicKey(value) {
  if (!value || value.length > 4096 || /[\r\n\0]/.test(value)) {
    return "SSH 公钥必须是单行且不超过 4096 个字符";
  }
  const match = /^(ssh-ed25519|ssh-rsa|ecdsa-sha2-nistp(?:256|384|521)|sk-ssh-ed25519@openssh\.com|sk-ecdsa-sha2-nistp256@openssh\.com)[ \t]+([A-Za-z0-9+/]+={0,2})(?:[ \t]+.*)?$/.exec(value);
  if (!match) return "SSH 公钥格式无效，请粘贴单行公钥或选择 .pub 文件";
  try {
    const decoded = atob(match[2]);
    if (decoded.length < 16) throw new Error("short key");
  } catch {
    return "SSH 公钥的 Base64 内容无效";
  }
  return null;
}

function updateSSHFields() {
  const enabled = elements.createSSHEnabled.checked;
  elements.createSSHFields.hidden = !enabled;
  elements.createSSHEnabled.setAttribute("aria-expanded", String(enabled));
  if (!enabled) elements.createSSHLoginAsRoot.checked = false;
  elements.createSSHLoginAsRoot.disabled = !enabled;
  updateSSHRootMode();
  if (enabled) {
    elements.createStartAfter.checked = true;
    elements.createStartAfter.disabled = true;
  } else {
    elements.createStartAfter.disabled = false;
  }
  updateProcessModeFields();
}

function updateSSHRootMode() {
  const sshEnabled = elements.createSSHEnabled.checked;
  const loginAsRoot = sshEnabled && elements.createSSHLoginAsRoot.checked;
  if (loginAsRoot) {
    if (elements.createSSHUsername.value !== "root") {
      elements.createSSHUsername.dataset.standardUsername = elements.createSSHUsername.value || "dev";
    }
    elements.createSSHUsername.value = "root";
  } else if (elements.createSSHUsername.value === "root") {
    elements.createSSHUsername.value = elements.createSSHUsername.dataset.standardUsername || "dev";
  }
  elements.createSSHUsername.disabled = !sshEnabled || loginAsRoot;
}

function updateProcessModeFields() {
  const sshEnabled = elements.createSSHEnabled.checked;
  if (sshEnabled) elements.createKeepAlive.checked = false;
  const keepAlive = elements.createKeepAlive.checked;
  elements.createKeepAlive.disabled = sshEnabled;
  elements.createArguments.disabled = sshEnabled || keepAlive;
  if (sshEnabled || keepAlive) elements.createArguments.value = "";
  if (keepAlive) elements.createStartAfter.checked = true;
}

async function readSSHPublicKeyFile() {
  const file = elements.createSSHPublicKeyFile.files?.[0];
  if (!file) return;
  elements.createSSHPublicKeyError.textContent = "";
  if (file.size > 16 * 1024) {
    elements.createSSHPublicKeyError.textContent = "公钥文件过大";
    elements.createSSHPublicKeyFile.value = "";
    return;
  }
  try {
    elements.createSSHPublicKey.value = (await file.text()).trim();
    elements.generatedSSHKeyStatus.textContent = "";
    const error = validateSSHPublicKey(elements.createSSHPublicKey.value);
    if (error) elements.createSSHPublicKeyError.textContent = error;
  } catch {
    elements.createSSHPublicKeyError.textContent = "无法读取公钥文件";
  }
}

function generatedPrivateKeyFilename() {
  const suffix = elements.createName.value.trim().toLowerCase()
    .replace(/[^a-z0-9_-]+/g, "-").replace(/^-+|-+$/g, "") || "ssh";
  return `id_container_gui_${suffix}_${Date.now()}`;
}

function downloadPrivateKey(privateKey, filename) {
  const url = URL.createObjectURL(new Blob([privateKey], { type: "application/x-pem-file" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.append(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

async function generateAndDownloadSSHKeyPair() {
  elements.generateSSHKeyPairButton.disabled = true;
  elements.generatedSSHKeyStatus.textContent = "正在浏览器中生成密钥…";
  try {
    const { publicKey, privateKey } = await ContainerGUIKeyGenerator.generateOpenSSHKeyPair();
    const filename = generatedPrivateKeyFilename();
    elements.createSSHPublicKey.value = publicKey;
    elements.createSSHPublicKeyFile.value = "";
    elements.createSSHPublicKey.removeAttribute("aria-invalid");
    elements.createSSHPublicKeyError.textContent = "";
    downloadPrivateKey(privateKey, filename);
    elements.generatedSSHKeyStatus.textContent = `公钥已填入，私钥已下载为 ${filename}；使用前请执行 chmod 600。`;
  } catch (error) {
    elements.generatedSSHKeyStatus.textContent = error.message || "密钥生成失败";
  } finally {
    elements.generateSSHKeyPairButton.disabled = false;
  }
}

function buildCreateRequest() {
  const errors = {};
  const name = elements.createName.value.trim();
  const image = elements.createImage.value.trim();
  if (!/^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/.test(name)) errors.name = "容器名称格式无效";
  if (!/^[A-Za-z0-9][A-Za-z0-9._:/@-]{0,511}$/.test(image)) errors.image = "镜像引用格式无效";
  const cpus = elements.createCPUs.value === "" ? null : Number(elements.createCPUs.value);
  if (cpus !== null && (!Number.isInteger(cpus) || cpus < 1 || cpus > 1024)) {
    errors.cpus = "CPU 必须为 1...1024 的整数";
  }
  const memoryMiB = elements.createMemory.value === "" ? null : Number(elements.createMemory.value);
  if (memoryMiB !== null && (!Number.isInteger(memoryMiB) || memoryMiB < 1 || memoryMiB > 1048576)) {
    errors.memoryMiB = "内存必须为 1...1048576 MiB 的整数";
  }
  let ports = [];
  let environment = [];
  try { ports = parsePortLines(elements.createPorts.value); } catch (error) { errors.ports = error.message; }
  try { environment = parseEnvironmentLines(elements.createEnvironment.value); } catch (error) { errors.environment = error.message; }
  const argumentsList = elements.createKeepAlive.checked
    ? [...KEEP_ALIVE_ARGUMENTS]
    : elements.createArguments.value.split(/\r?\n/).filter((item) => item.length > 0);
  if (argumentsList.length > 64 || argumentsList.some((item) => item.length > 4096)) {
    errors.arguments = "进程参数数量或内容无效";
  }
  const mode = ContainerGUIOdooCreateForm.createFormMode(image);
  const hostPath = elements.createSharedHostPath.value.trim();
  const containerPath = elements.createSharedContainerPath.value.trim();
  let sharedDirectory = null;
  if (hostPath) {
    if (!isSafeAbsoluteMountPath(hostPath)) {
      errors["sharedDirectory.hostPath"] = "本机目录必须是安全的非根绝对路径";
    }
    if (!isSafeAbsoluteMountPath(containerPath)) {
      errors["sharedDirectory.containerPath"] = "容器目录必须是安全的非根绝对路径";
    } else if (mode.isOdoo && containerPath !== "/mnt/extra-addons") {
      errors["sharedDirectory.containerPath"] = "Odoo 自定义模块目录必须为 /mnt/extra-addons";
    }
    sharedDirectory = { hostPath, containerPath };
  }
  let odooDatabase = null;
  if (mode.isOdoo) {
    const host = elements.createOdooDatabaseHost.value.trim();
    const port = Number(elements.createOdooDatabasePort.value);
    if (!isValidOdooDatabaseHost(host)) errors["odooDatabase.host"] = "数据库地址格式无效";
    if (!Number.isInteger(port) || port < 1 || port > 65535) {
      errors["odooDatabase.port"] = "数据库端口必须在 1...65535 之间";
    }
    if (environment.some((entry) => entry.name === "HOST" || entry.name === "PORT")) {
      errors.environment = "已使用 Odoo 数据库字段，环境变量不能重复定义 HOST 或 PORT";
    }
    odooDatabase = { host, port };
  }
  if (Object.keys(errors).length) {
    renderCreateErrors(errors);
    return null;
  }
  const request = {
    name, image, ports, environment, arguments: argumentsList,
    startAfterCreate: elements.createStartAfter.checked
  };
  if (sharedDirectory) request.sharedDirectory = sharedDirectory;
  if (odooDatabase) request.odooDatabase = odooDatabase;
  if (elements.createSSHEnabled.checked) {
    const hostPort = Number(elements.createSSHHostPort.value);
    const loginAsRoot = elements.createSSHLoginAsRoot.checked;
    const username = elements.createSSHUsername.value.trim();
    const publicKey = elements.createSSHPublicKey.value.trim();
    if (!Number.isInteger(hostPort) || hostPort < 1024 || hostPort > 65535) {
      errors["ssh.hostPort"] = "SSH 主机端口必须在 1024...65535 之间";
    } else if (ports.some((mapping) => mapping.hostPort === hostPort)) {
      errors["ssh.hostPort"] = "SSH 主机端口不能与其他端口映射重复";
    }
    if (loginAsRoot ? username !== "root" : username === "root" || !/^[a-z_][a-z0-9_-]{0,31}$/.test(username)) {
      errors["ssh.username"] = loginAsRoot
        ? "选择 root 登录时，SSH 用户名必须为 root"
        : "SSH 用户名必须为 1...32 位小写安全名称；root 需使用专用选项";
    }
    const publicKeyError = validateSSHPublicKey(publicKey);
    if (publicKeyError) errors["ssh.publicKey"] = publicKeyError;
    const reservedEnvironmentNames = new Set([
      "CONTAINER_GUI_SSH_USER", "CONTAINER_GUI_SSH_AUTHORIZED_KEY"
    ]);
    if (environment.some((entry) => reservedEnvironmentNames.has(entry.name))) {
      errors.environment = "环境变量使用了 SSH 快速配置的保留名称";
    }
    if (argumentsList.length) {
      errors.arguments = "启用 SSH 时不能同时填写进程参数";
    }
    if (Object.keys(errors).length) {
      renderCreateErrors(errors);
      return null;
    }
    request.startAfterCreate = true;
    request.ssh = { hostPort, username, publicKey, loginAsRoot };
  }
  if (cpus !== null) request.cpus = cpus;
  if (memoryMiB !== null) request.memoryMiB = memoryMiB;
  return request;
}

async function createContainer(event) {
  event.preventDefault();
  if (state.createSubmitting) return;
  clearCreateErrors();
  const body = buildCreateRequest();
  if (!body) {
    elements.createFormStatus.textContent = "请修正标出的字段。";
    return;
  }
  setImagesExpanded(true);
  state.createSubmitting = true;
  elements.submitCreateContainerButton.disabled = true;
  elements.createFormStatus.textContent = "正在提交创建操作…";
  elements.imagePullProgress.hidden = true;
  try {
    const operation = await fetchJSON(ENDPOINTS.containers, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Idempotency-Key": crypto.randomUUID()
      },
      body: JSON.stringify(body)
    });
    elements.createEnvironment.value = "";
    closeDialog(elements.createContainerDialog);
    showOperationStatus("容器创建已排队", false, elements.workspaceOperationStatus);
    await pollOperation(operation.id, elements.workspaceOperationStatus);
    window.location.hash = "containers";
    elements.createContainerForm.reset();
    elements.generatedSSHKeyStatus.textContent = "";
    updateImageSpecificCreateFields();
    updateSSHFields();
  } catch (error) {
    const errors = Object.fromEntries((error.problem?.fieldErrors || []).map((item) => [item.field, item.message]));
    renderCreateErrors(errors);
    elements.createFormStatus.textContent = formatProblem(error);
    showOperationStatus(formatProblem(error), true, elements.workspaceOperationStatus);
  } finally {
    state.createSubmitting = false;
    elements.submitCreateContainerButton.disabled = false;
  }
}

function formatProblem(error) {
  const code = error.problem?.code;
  if (code === "OPERATION_IN_PROGRESS") return "该容器已有操作进行中，请等待完成。";
  if (code === "STATE_CONFLICT") return "目标状态已变化，请刷新后重试。";
  if (code === "CLI_TIMEOUT") return "CLI 执行超时，页面将保留当前状态。";
  if (code === "REGISTRY_RATE_LIMITED") return "镜像平台请求过于频繁，请稍后重试。";
  if (code === "REGISTRY_UNAVAILABLE") return "镜像平台当前不可用，本机镜像不受影响。";
  return code ? `${error.message}（${code}）` : error.message;
}

async function loadRecentLogs() {
  if (!state.selectedID) return;
  const selectedID = state.selectedID;
  elements.loadLogsButton.disabled = true;
  elements.logStatus.textContent = "正在读取最近日志…";
  try {
    const logs = await fetchJSON(`${ENDPOINTS.containers}/${encodeURIComponent(selectedID)}/logs?tail=200`);
    if (state.selectedID !== selectedID) return;
    setLogOutput(logs.text, logs.truncated);
    elements.logStatus.textContent = state.logTruncated ? "最近日志（已截断）" : `读取于 ${formatTime(logs.observedAt)}`;
  } catch (error) {
    if (state.selectedID === selectedID) elements.logStatus.textContent = formatProblem(error);
  } finally {
    if (state.selectedID === selectedID) elements.loadLogsButton.disabled = false;
  }
}

function startFollowingLogs({ reconnect = false } = {}) {
  if (!state.selectedID) return;
  stopFollowingLogs();
  const selectedID = state.selectedID;
  elements.followLogsButton.textContent = "停止跟随";
  elements.logStatus.textContent = reconnect ? "正在重新连接实时日志…" : "正在连接实时日志…";
  const source = new EventSource(`${ENDPOINTS.containers}/${encodeURIComponent(selectedID)}/logs/stream?tail=200`);
  state.eventSource = source;
  source.addEventListener("open", () => {
    state.reconnectAttempts = 0;
    elements.logStatus.textContent = "正在实时跟随";
  });
  source.addEventListener("log", (event) => {
    if (state.eventSource === source && state.selectedID === selectedID) appendLog(parseEventText(event.data));
  });
  source.addEventListener("warning", (event) => {
    const message = parseEventMessage(event.data);
    elements.logStatus.textContent = `警告：${message}`;
  });
  source.addEventListener("end", (event) => {
    const payload = safeJSON(event.data);
    stopFollowingLogs(`日志流已结束（退出码 ${payload?.exitCode ?? "未知"}）`);
  });
  source.onerror = () => {
    source.close();
    if (state.eventSource !== source || state.selectedID !== selectedID) return;
    state.eventSource = null;
    elements.logStatus.textContent = "实时日志连接中断，准备重连…";
    scheduleLogReconnect();
  };
}

function scheduleLogReconnect() {
  window.clearTimeout(state.reconnectTimer);
  state.reconnectAttempts += 1;
  if (state.reconnectAttempts > 3) {
    elements.logStatus.textContent = "实时日志已断开，可点击“重新连接”。";
    elements.followLogsButton.textContent = "重新连接";
    return;
  }
  const reconnectDelay = state.reconnectAttempts * 1000;
  state.reconnectTimer = window.setTimeout(() => startFollowingLogs({ reconnect: true }), reconnectDelay);
}

function stopFollowingLogs(message = "尚未跟随") {
  window.clearTimeout(state.reconnectTimer);
  state.eventSource?.close();
  state.eventSource = null;
  if (state.logRenderTimer !== null) flushLogOutput();
  elements.followLogsButton.textContent = "实时跟随";
  if (message) elements.logStatus.textContent = message;
}

function appendLog(text) {
  if (typeof text !== "string" || !text) return;
  const combined = state.logText + text.slice(-LOG_DISPLAY_LIMIT);
  state.logTruncated ||= text.length > LOG_DISPLAY_LIMIT || combined.length > LOG_DISPLAY_LIMIT;
  state.logText = combined.slice(-LOG_DISPLAY_LIMIT);
  if (state.logRenderTimer === null) state.logRenderTimer = window.setTimeout(flushLogOutput, 100);
}

function setLogOutput(text, truncated = false) {
  state.logText = typeof text === "string" ? text.slice(-LOG_DISPLAY_LIMIT) : "";
  state.logTruncated = Boolean(truncated) || (typeof text === "string" && text.length > LOG_DISPLAY_LIMIT);
  flushLogOutput();
}

function flushLogOutput() {
  window.clearTimeout(state.logRenderTimer);
  state.logRenderTimer = null;
  elements.logOutput.textContent = (state.logTruncated ? "［较早日志已从页面移除］\n" : "") + state.logText;
  elements.logOutput.scrollTop = elements.logOutput.scrollHeight;
}

function safeJSON(value) {
  try { return JSON.parse(value); } catch { return null; }
}

function parseEventText(value) {
  const payload = safeJSON(value);
  return payload?.text ?? value;
}

function parseEventMessage(value) {
  const payload = safeJSON(value);
  return payload?.message ?? value;
}

function formatTime(value) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return new Intl.DateTimeFormat(globalThis.ContainerGUII18n?.locale() || "zh-Hans", { hour: "2-digit", minute: "2-digit", second: "2-digit" }).format(date);
}

function formatPercent(value) {
  return Number.isFinite(value) && value >= 0 ? `${value.toFixed(2)}%` : "—";
}

function formatBytes(value) {
  if (!Number.isFinite(value) || value < 0) return "—";
  const units = ["B", "KiB", "MiB", "GiB", "TiB"];
  let amount = value;
  let unit = 0;
  while (amount >= 1024 && unit < units.length - 1) {
    amount /= 1024;
    unit += 1;
  }
  return unit === 0 ? `${Math.round(amount)} ${units[unit]}` : `${amount.toFixed(2)} ${units[unit]}`;
}

function showToast(message) {
  if (toastVisibilityTimer !== null) window.clearTimeout(toastVisibilityTimer);
  if (toastExitTimer !== null) window.clearTimeout(toastExitTimer);
  elements.toast.textContent = message;
  elements.toast.hidden = false;
  elements.toast.classList.remove("is-showing", "is-hiding");
  if (!prefersReducedMotion()) {
    void elements.toast.offsetWidth;
    elements.toast.classList.add("is-showing");
  }
  toastVisibilityTimer = window.setTimeout(() => {
    toastVisibilityTimer = null;
    if (prefersReducedMotion()) {
      elements.toast.hidden = true;
      return;
    }
    elements.toast.classList.remove("is-showing");
    elements.toast.classList.add("is-hiding");
    toastExitTimer = window.setTimeout(() => {
      toastExitTimer = null;
      elements.toast.hidden = true;
      elements.toast.classList.remove("is-hiding");
    }, TOAST_EXIT_DURATION_MS);
  }, 2200);
}

window.addEventListener("hashchange", () => {
  resetANEPower();
  renderWorkspace();
  void refreshANEPower();
  window.scrollTo({ top: 0, behavior: "instant" });
  elements.pageTitle.focus({ preventScroll: true });
});
elements.searchInput.addEventListener("input", renderContainers);
elements.labelInput.addEventListener("input", renderContainers);
elements.checkUpdatesButton.addEventListener("click", () => checkForUpdates());
elements.startSystemButton.addEventListener("click", startSystem);
elements.closeUpdateDialogButton.addEventListener("click", () => closeDialog(elements.updateDialog, "dismiss"));
elements.closeDetailButton.addEventListener("click", closeDetail);
globalThis.ContainerGUIOdooEditor = globalThis.ContainerGUIOdooDatabase?.attach({
  request: fetchJSON,
  openDialog,
  closeDialog,
  getContainers: () => state.containers
});
elements.copySSHCommandButton.addEventListener("click", copySSHCommand);
elements.loadLogsButton.addEventListener("click", loadRecentLogs);
elements.followLogsButton.addEventListener("click", () => {
  if (state.eventSource) stopFollowingLogs("已停止跟随");
  else startFollowingLogs();
});
elements.toggleImagesButton.addEventListener("click", () => {
  setImagesExpanded(elements.toggleImagesButton.getAttribute("aria-expanded") !== "true");
});
elements.previousLocalImagesButton.addEventListener("click", () => showLocalImagePage(state.localImagePage - 1));
elements.nextLocalImagesButton.addEventListener("click", () => showLocalImagePage(state.localImagePage + 1));
elements.openPullImageButton.addEventListener("click", openPullImageDialog);
elements.cancelPullImageButton.addEventListener("click", () => closeDialog(elements.pullImageDialog, "cancel"));
elements.pullImageRegistry.addEventListener("change", updatePullRegistryHint);
elements.pullImageForm.addEventListener("submit", submitImagePull);
elements.remoteRegistryForm.addEventListener("submit", searchRemoteRepositories);
elements.previousRepositoriesButton.addEventListener("click", showPreviousRemoteRepositories);
elements.nextRepositoriesButton.addEventListener("click", showNextRemoteRepositories);
elements.previousTagsButton.addEventListener("click", showPreviousRemoteTags);
elements.nextTagsButton.addEventListener("click", showNextRemoteTags);
elements.openCreateContainerButton.addEventListener("click", openCreateContainerDialog);
elements.cancelCreateContainerButton.addEventListener("click", () => closeDialog(elements.createContainerDialog, "cancel"));
elements.createImage.addEventListener("input", updateImageSpecificCreateFields);
elements.createImage.addEventListener("change", updateImageSpecificCreateFields);
elements.createSSHEnabled.addEventListener("change", updateSSHFields);
elements.createSSHLoginAsRoot.addEventListener("change", updateSSHRootMode);
elements.createSSHPublicKeyFile.addEventListener("change", readSSHPublicKeyFile);
elements.generateSSHKeyPairButton.addEventListener("click", generateAndDownloadSSHKeyPair);
elements.createKeepAlive.addEventListener("change", updateProcessModeFields);
elements.createContainerForm.addEventListener("submit", createContainer);
elements.confirmDialog.querySelector("form").addEventListener("submit", (event) => {
  event.preventDefault();
  closeDialog(elements.confirmDialog, event.submitter?.value || "cancel");
});
document.addEventListener("keydown", (event) => {
  if (event.key !== "Escape" || event.defaultPrevented) return;
  const openDialogElement = document.querySelector("dialog[open]");
  if (!openDialogElement) {
    if (state.activeView === "containers" && state.selectedID) closeDetail();
    return;
  }
  event.preventDefault();
  closeDialog(openDialogElement, "cancel");
});
for (const dialog of document.querySelectorAll("dialog")) {
  dialog.addEventListener("cancel", (event) => {
    event.preventDefault();
    closeDialog(dialog, "cancel");
  });
  dialog.addEventListener("close", () => {
    const pendingClose = dialogCloseTimers.get(dialog);
    if (pendingClose !== undefined) window.clearTimeout(pendingClose);
    dialogCloseTimers.delete(dialog);
    dialog.classList.remove("is-closing");
  });
}
document.addEventListener("visibilitychange", () => {
  resetANEPower();
  if (document.visibilityState === "visible") refreshDashboard();
});
window.addEventListener("pagehide", resetANEPower);
document.addEventListener("container-gui-language-change", () => {
  globalThis.ContainerGUIAILogs?.languageChanged();
  renderWorkspace();
  renderContainers();
  renderHostUsage();
  renderANEPower();
  if (state.imagesLoaded) renderImages({ items: state.images });
  if (state.remoteSearchParameters) renderRemoteRepositories();
  if (state.selectedRemoteRepository) renderRemoteTags();
  if (state.selectedDetail) {
    renderFacts(state.selectedDetail.summary);
    renderActions(state.selectedDetail.summary);
    renderSSHStatus(state.selectedSSHStatus, state.selectedDetail.summary);
  }
  if (state.updateSummary?.updateAvailable && elements.updateDialog.open) {
    renderUpdateDialog(state.updateSummary);
  }
  globalThis.ContainerGUII18n?.apply(document.body);
});
window.setInterval(() => {
  if (document.visibilityState === "visible") refreshDashboard();
}, REFRESH_INTERVAL_MS);
globalThis.ContainerGUIVolumes = globalThis.VolumeDashboard.start(fetchJSON, formatBytes);
globalThis.ContainerGUIDisks = globalThis.ContainerGUIDiskHealth.start(fetchJSON, formatBytes);
renderWorkspace();
loadApplicationVersion();
updateImageSpecificCreateFields();
updateSSHFields();
refreshDashboard().finally(() => checkForUpdates({ automatic: true }));
globalThis.ContainerGUIEngineUpdate.start(fetchJSON);
