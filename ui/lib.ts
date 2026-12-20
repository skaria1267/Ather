import { invoke, Channel } from "@tauri-apps/api/core";
export { invoke, Channel };
export type Provider = {
  missingKey?: boolean;
  extra?: {
    modelsPath?: string;
    headers?: string;
    proxy?: string;
    body?: string;
    timeout?: number;
    tags?: boolean;
    context?: number;
    modelContext?: Record<string, number>;
    rates?: string;
    favorites?: string[];
    disabled?: string[];
    caps?: Record<string, Record<string, string>>;
  };
  id: string;
  name: string;
  base: string;
  auth: string;
  protocol: string;
  raw: boolean;
  stream: boolean;
  models: string[];
  header: string;
  cache: string;
};
export type Message = {
  liveOutput?: Record<string, string>;
  pinned?: boolean;
  preset?: string;
  switchNote?: string;
  protocol?: string;
  requestId?: string;
  status?: number;
  finish?: string;
  latency?: number;
  stream?: boolean;
  thoughtMs?: number;
  cost?: number;
  imageInfo?: string;
  cut?: number;
  outline?: string;
  covered?: number[];
  summaryUsage?: Record<string, number>;

  fileText?: boolean;
  logs?: import("./work").Log[];
  ask?: import("./work").Approval | null;
  role: string;
  text: string;
  image?: string;
  moreImages?: string[];
  thought?: string;
  hidden?: boolean;
  model?: string;
  source?: string;
  provider?: string;
  events?: number;
  retryAt?: number;
  eventTypes?: Record<string, number>;
  usage?: Record<string, number>;
  error?: string;
  ms?: number;
};
export type Compression = {
  // Indices in the immutable message prefix, including failures in the numbering.
  indices: number[];
  note: string;
  usage?: Record<string, number>;
};
export type Thread = {
  compression?: Compression;
  partial?: Message;
  effort?: string;
  owned?: boolean;
  preset?: string;
  switchNote?: string;
  panelOpen?: boolean;
  panelTab?: string;
  exclusions?: string;
  draftFile?: boolean;
  namingUsage?: Record<string, number>;
  mode?: string;
  search?: string;
  rules?: string;
  ruleLines?: string[];
  id: string;
  title: string;
  source: "default" | "auto" | "manual";
  provider: string;
  model: string;
  draft: string;
  image?: string;
  moreImages?: string[];
  messages: Message[];
  folder?: string;
  trash?: boolean;
  pin?: boolean;
  archive?: boolean;
  updated: number;
  group: string;
};
export type Project = {
  label?: string;
  closed?: boolean;
  model?: string;
  provider?: string;
  mode?: string;
  preset?: string;
  exclusions?: string;
};
export type Preset = {
  id: string;
  name: string;
  prompt: string;
  blocks: import("./work").Block[];
  workspace?: string;
  custom?: string;
  updated: number;
};
export type Data = {
  purged?: string[];
  projects?: Record<string, Project>;
  presets?: Preset[];
  appearance?: {
    size?: number;
    compact?: boolean;
    thinking?: string;
    left?: number;
    right?: number;
  };
  prefs?: import("./work").Prefs;
  lang: number;
  theme: number;
  auto: boolean;
  prompt: string;
  current: string;
  threads: Thread[];
  defaultId: string;
};
export const initial: Data = {
  lang: 0,
  theme: 0,
  auto: true,
  prompt: "",
  current: "",
  threads: [],
  defaultId: "",
};
export const uuid = () => crypto.randomUUID();
export const create = (p?: Provider, folder?: string): Thread => {
  const id = uuid();
  return {
    id,
    group: id,
    title: "",
    source: "default",
    provider: p?.id || "",
    model: p?.models[0] || "",
    draft: "",
    messages: [],
    updated: Date.now(),
    folder,
  };
};
export const clean = (s: string, n: number) =>
  Array.from(s.replace(/\s+/g, " ").trim()).slice(0, n).join("");
export const autoTitle = (s: string) =>
  clean(
    s.replace(/[*#_~`>]/g, "").replace(/^[\p{P}\s]+|[\p{P}\s]+$/gu, ""),
    24,
  );
export const emptyProvider = (): Provider => ({
  id: uuid(),
  name: "",
  base: "",
  protocol: "chat",
  auth: "bearer",
  header: "X-Token",
  cache: "default",
  models: [],
  stream: true,
  raw: false,
});
export const protocols: Record<string, string> = {
  chat: "OpenAI Chat Completions",
  responses: "OpenAI Responses",
  claude: "Anthropic Messages",
};
export const errorText = (e: string, n: number) => {
  if (e.startsWith("HTTP 429 ")) e = "HTTP 429";
  if (e === "web_virtual") e = "browser_virtual";
  const rows: Record<string, string[]> = {
    browser_virtual: [
      "DNS 返回 198.18 或 198.19 开头的虚拟地址，访问已停止。若使用 Clash，请将目标域名加入 Fake-IP 排除列表并重新检查。",
      "DNS 傳回 198.18 或 198.19 開頭的虛擬位址，已停止存取。若使用 Clash，請將目標網域加入 Fake-IP 排除清單後再檢查。",
      "DNS returned a 198.18 or 198.19 reserved address. If using Clash, exclude this domain from Fake-IP and check again.",
    ],
    browser_domain: [
      "请只填域名，例如 www.bing.com。",
      "請只填網域，例如 www.bing.com。",
      "Enter a domain only, such as www.bing.com.",
    ],
    browser_dns: [
      "无法解析目标的 IPv4 地址，尚未启动浏览器。请检查 DNS。",
      "無法解析目標 IPv4 位址，尚未啟動瀏覽器。請檢查 DNS。",
      "IPv4 lookup failed before browser launch. Check DNS.",
    ],
    browser_address: [
      "地址受限或解析到非公网地址，已阻止访问。",
      "位址受限或解析至非公網位址，已阻止存取。",
      "Restricted URL or non-public DNS result. Access blocked.",
    ],
    browser_legacy: [
      "浏览器组件版本较旧，无法定位错误。请同步更新 EXE 旁的 Aether-Browser 文件夹。",
      "瀏覽器元件版本較舊，無法定位錯誤。請同步更新 EXE 旁的 Aether-Browser 資料夾。",
      "Old companion lacks diagnostics. Update the Aether-Browser folder beside the EXE.",
    ],
    browser_component: [
      "浏览器组件加载失败，请重新完整解压便携包。",
      "瀏覽器元件載入失敗，請重新完整解壓便攜包。",
      "Browser component did not load. Extract the complete portable ZIP.",
    ],
    browser_launch: [
      "独立浏览器启动失败。请在本地应用中核对程序路径并检查联动。",
      "獨立瀏覽器啟動失敗。請在本機應用中核對程式路徑並檢查整合。",
      "Browser launch failed. Verify its executable and check integration in Local apps.",
    ],
    browser_control: [
      "浏览器已启动，自动化连接失败。请检查浏览器版本与策略。",
      "瀏覽器已啟動，自動化連線失敗。請檢查瀏覽器版本與原則。",
      "Browser started but automation failed. Check browser version and policy.",
    ],
    browser_tls: [
      "浏览器已启动，站点的证书或 TLS 连接失败。请核对地址和系统时间。",
      "瀏覽器已啟動，網站憑證或 TLS 連線失敗。請核對網址及系統時間。",
      "Browser started. Check the site certificate, URL and system clock.",
    ],
    browser_connection: [
      "浏览器已启动，但无法直接连接目标站点。独立窗口不使用系统 HTTP 代理。",
      "瀏覽器已啟動，但無法直接連線到網站。獨立視窗不使用系統 HTTP 代理。",
      "Browser started but the direct connection failed. This window does not use the system HTTP proxy.",
    ],
    browser_resolve: [
      "浏览器已启动，但页面加载时无法解析域名。请核实最终站点是否改变。",
      "瀏覽器已啟動，但載入頁面時無法解析網域。請核對最終網站是否改變。",
      "Browser started but hostname resolution failed during navigation. Verify the final site.",
    ],
    browser_policy: [
      "浏览器已启动，访问被浏览器或系统策略阻止。请核对目标网站的访问权限。",
      "瀏覽器已啟動，存取遭瀏覽器或系統原則阻擋。請核對網站的存取權限。",
      "Browser started. Browser or system policy denied access to the site.",
    ],
    browser_navigation: [
      "浏览器已启动，页面加载失败。请检查网络、证书和目标网址。",
      "瀏覽器已啟動，頁面載入失敗。請檢查網路、憑證與目標網址。",
      "Browser started but navigation failed. Check connectivity, certificate and URL.",
    ],
    browser_redirect_loop: [
      "页面跳回已访问的站点或超过两次跨站跳转，已停止。请核实最终网址。",
      "頁面跳回已造訪的網站或超過兩次跨站跳轉，已停止。請核對最終網址。",
      "Stopped after a repeated site or more than two cross-origin redirects. Verify the final URL.",
    ],
    browser_redirect_limit: [
      "本次联网次数已用完，未打开跳转目标。请核对联网次数上限。",
      "本次連網次數已用完，未開啟跳轉目標。請核對連網次數上限。",
      "Web request limit reached. The redirect was not opened. Check your web budget.",
    ],
    browser_redirect: [
      "页面跳转到其他来源，已停止。请核实最终网址并单独授权。",
      "頁面跳轉到其他來源，已停止。請核實最終網址並單獨授權。",
      "Cross-origin navigation blocked. Verify the final URL and approve it separately.",
    ],
    browser_http: [
      "目标网站返回 HTTP 错误，请检查页面地址或访问权限。",
      "目標網站傳回 HTTP 錯誤，請檢查頁面位址或存取權限。",
      "The site returned an HTTP error. Check the URL or access permissions.",
    ],
    browser_timeout: [
      "浏览器已启动，网页加载超时。",
      "瀏覽器已啟動，網頁載入逾時。",
      "Browser started but the page load timed out.",
    ],
    browser_busy: [
      "浏览器正在使用、配置已更改或窗口数达到上限。请结束当前操作或关闭闲置窗口。",
      "瀏覽器正在使用、設定已變更或視窗數已達上限。請結束目前操作或關閉閒置視窗。",
      "Browser busy, settings changed or window limit reached. Finish the action or close unused windows.",
    ],
    browser_closed: [
      "浏览器窗口已关闭或接管已超时。",
      "瀏覽器視窗已關閉或接管已逾時。",
      "The browser closed or handoff timed out.",
    ],
    browser_sensitive: [
      "页面仍含登录框或接管后已离开原站点，已停止读取。",
      "頁面仍含登入框或接管後離開原站點，已停止讀取。",
      "Login prompt or site change detected. Reading stopped.",
    ],
    browser_locator: [
      "未找到符合要求的页面元素，请核对选择器。",
      "未找到符合要求的頁面元素，請核對選擇器。",
      "Element unavailable. Check the selector.",
    ],
    browser_capture: [
      "浏览器打开了网页，但截图失败。",
      "瀏覽器開啟了網頁，但截圖失敗。",
      "Page opened but screenshot failed.",
    ],
    browser_page: [
      "网页已打开，未能完成页面操作。",
      "網頁已開啟，未能完成頁面操作。",
      "Page opened but the browser action failed.",
    ],
    uncertain: [
      "外部提交状态不明，请到目标网站核实，切勿重复提交",
      "外部提交狀態不明，請前往目標網站核實，切勿重複提交",
      "Submission status unknown. Check the destination before submitting again.",
    ],
    "HTTP 401": [
      "密钥无效或无权限",
      "金鑰無效或無權限",
      "Invalid key or insufficient permissions",
    ],
    "HTTP 403": ["访问被拒绝", "存取被拒絕", "Access denied"],
    "HTTP 404": [
      "检查接口地址或手填模型",
      "檢查介面位址或手動輸入模型",
      "Check endpoint or enter model manually",
    ],
    "HTTP 429": [
      "请求过于频繁，请稍后重试",
      "請求過於頻繁，請稍後重試",
      "Rate limited. Try again later.",
    ],
    "HTTP 400": [
      "请求参数不兼容",
      "請求參數不相容",
      "Unsupported request parameters",
    ],
    https: [
      "外部地址仅支持 HTTPS",
      "外部位址僅支援 HTTPS",
      "HTTPS required outside localhost",
    ],
    address: [
      "请输入完整地址，不含密码或查询参数",
      "請輸入完整位址，不含密碼或查詢參數",
      "Enter a full URL without credentials or query parameters",
    ],
    network: [
      "连接失败，请检查地址与网络",
      "連線失敗，請檢查位址與網路",
      "Connection failed. Check URL and network.",
    ],
    key: ["请填写密钥", "請填寫金鑰", "Enter your API key"],
    rekey: [
      "连接目标已变更，请重新输入密钥",
      "連線目標已變更，請重新輸入金鑰",
      "Destination changed. Enter the key again.",
    ],
    config: [
      "请重新选择供应商和模型",
      "請重新選擇供應商和模型",
      "Select a valid provider and model",
    ],
    storage: ["本地存储出错", "本機儲存錯誤", "Local storage error"],
    header: [
      "存在保留字段或无效的请求头，请检查高级配置",
      "請檢查保留欄位與自訂標頭",
      "Check protected fields and request headers",
    ],
    empty: [
      "未收到可展示内容",
      "未收到可顯示內容",
      "No displayable content received",
    ],
    interrupted: [
      "连接中断，内容不完整",
      "連線中斷，內容不完整",
      "Connection interrupted. Partial reply.",
    ],
    timeout: ["请求超时", "請求逾時", "Request timed out"],
    stopped: ["已停止", "已停止", "Stopped"],
    limit: ["已达到输出上限", "已達輸出上限", "Output limit reached"],
    admin: [
      "请以普通用户运行应用",
      "請以一般使用者執行應用程式",
      "Run without elevation",
    ],
    denied: ["已拒绝，任务停止", "已拒絕，工作停止", "Denied. Task stopped."],
    web_network: [
      "网址解析到了非公网地址，已停止。请检查 DNS 或代理的虚拟 IP 设置。",
      "網址解析至非公網位址，已停止。請檢查 DNS 或代理的虛擬 IP 設定。",
      "Non-public DNS answer blocked. Check DNS or proxy virtual IP settings.",
    ],
    web_redirect: [
      "网站重定向到其他来源或受限地址，已停止。请确认最终的 HTTPS 网址。",
      "網站重新導向其他來源或受限位址，已停止。請確認最終的 HTTPS 網址。",
      "Redirect blocked. Check the destination HTTPS URL.",
    ],
    web_domain: [
      "目标网站超出联网设置允许的域名范围。",
      "目標網站超出連網設定允許的網域範圍。",
      "Site is outside the allowed domains.",
    ],
    web_url: [
      "网页地址受限，请使用标准端口的公开 HTTPS 网址。",
      "網頁位址受限，請使用標準連接埠的公開 HTTPS 網址。",
      "Use a public HTTPS URL on the standard port.",
    ],
    browser_config: [
      "请先选择浏览器。工作区只读模式不支持浏览器。",
      "請先選擇瀏覽器。工作區唯讀模式不支援瀏覽器。",
      "Choose a browser first. Read-only workspaces do not offer browser control.",
    ],
    browser_missing: [
      "缺少浏览器组件。请完整解压便携包，保留 EXE 旁的 Aether-Browser 文件夹。",
      "缺少瀏覽器元件。請完整解壓便攜包，保留 EXE 旁的 Aether-Browser 資料夾。",
      "Extract the full portable ZIP with the Aether-Browser folder beside the EXE.",
    ],
    blocked: ["权限或路径受限", "權限或路徑受限", "Permission or path blocked"],
    conflict: [
      "文件已变化或同名，请重新确认",
      "檔案已變更或同名，請重新確認",
      "Changed file or name conflict. Review before retrying.",
    ],
    missing: [
      "未找到文件或所需组件",
      "找不到檔案或所需元件",
      "File or required component missing",
    ],
    browser: [
      "浏览器已关闭、页面受限或定位失败，请核对网址与目标元素",
      "瀏覽器已關閉、網頁受限或定位失敗，請核對網址與目標元素",
      "Browser closed, site restricted or locator unavailable. Review the URL and selector.",
    ],
    paused: [
      "请先核对并结束或继续上次中断的任务",
      "請先核對並結束或繼續上次中斷的工作",
      "Review and finish or resume the interrupted task first.",
    ],
    office: [
      "Office 导出失败，请先关闭相应程序",
      "Office 匯出失敗，請先關閉對應程式",
      "Office export failed. Close the corresponding app first.",
    ],
    tool: [
      "请在工作区启用对应工具",
      "請在工作區啟用對應工具",
      "Enable this tool in a workspace",
    ],
    format: ["响应格式不兼容", "回應格式不相容", "Unexpected response format"],
    image: [
      "仅支持 4 MB 以内的 PNG、JPEG 或 WebP",
      "僅支援 4 MB 以內的 PNG、JPEG 或 WebP",
      "Use PNG, JPEG or WebP up to 4 MB",
    ],
    size: ["数据过大，未保存", "資料過大，未儲存", "Data too large to save"],
    upstream: ["上游返回错误", "上游回傳錯誤", "Provider returned an error"],
  };
  return (
    (e.startsWith("HTTP") ? e + " " : "") +
    (rows[e]?.[n] || ["操作失败", "操作失敗", "Operation failed"][n])
  );
};
export function branch(c: Thread, count: number): Thread {
  return {
    ...c,
    id: uuid(),
    partial: undefined,
    compression: c.compression?.indices.every((i) => i < count)
      ? c.compression
      : undefined,
    pin: false,
    draftFile: false,
    archive: false,
    draft: "",
    image: "",
    moreImages: [],
    messages: c.messages.slice(0, count),
    updated: Date.now(),
  };
}
