import React from "react";
import {
  Plug,
  FolderOpen,
  Languages,
  Plus,
  Settings2,
  Search,
  Check,
  X,
  ArrowUp,
  Square,
  ArrowLeft,
  ChevronDown,
  ChevronRight,
  ChevronLeft,
  PanelLeft,
  Trash2,
  RotateCcw,
  Copy,
  FilePenLine,
  MessageCircle,
  RefreshCw,
  AlertTriangle,
  Sun,
  Moon,
  Monitor,
  Pin,
  Archive,
  Menu,
  MoreHorizontal,
  Eye,
  EyeOff,
  PanelRight,
  Folder,
  Paperclip,
  Minimize2,
  Star,
  Lightbulb,
  LoaderCircle,
} from "lucide-react";
const icons = {
  Plug,
  FolderOpen,
  Languages,
  Plus,
  Settings2,
  Search,
  Check,
  X,
  ArrowUp,
  Square,
  ArrowLeft,
  ChevronDown,
  ChevronRight,
  ChevronLeft,
  PanelLeft,
  Trash2,
  RotateCcw,
  Copy,
  FilePenLine,
  MessageCircle,
  RefreshCw,
  AlertTriangle,
  Sun,
  Moon,
  Monitor,
  Pin,
  Archive,
  Menu,
  MoreHorizontal,
  Eye,
  EyeOff,
  PanelRight,
  Folder,
  Paperclip,
  Minimize2,
  Star,
  Lightbulb,
  LoaderCircle,
};
export function Icon({
  name,
  size = 16,
}: {
  name: keyof typeof icons | "logo";
  size?: number;
}) {
  const p = {
    width: size,
    height: size,
    strokeWidth: size >= 20 ? 1.5 : 1.75,
    stroke: "currentColor",
    fill: "none",
    "aria-hidden": true,
    focusable: false,
  } as const;
  if (name === "logo")
    return (
      <svg {...p} viewBox="0 0 24 24" strokeLinejoin="round">
        <path d="M12 2 20.5 12 12 22 3.5 12Z M12 8.2 15.2 12 12 15.8 8.8 12Z" />
      </svg>
    );
  const C = icons[name];
  return <C {...p} />;
}
export const langs = ["简体中文", "繁體中文", "English"];
export const L = (n: number) => (a: string, b: string, c: string) =>
  [a, b, c][n];
export function Language({
  lang,
  change,
}: {
  lang: number;
  change: (v: number) => void;
}) {
  return (
    <label className="language">
      <Icon name="Languages" size={18} />
      <select
        aria-label="Language"
        value={lang}
        onChange={(e) => change(+e.target.value)}
      >
        {langs.map((l, i) => (
          <option key={l} value={i}>
            {l}
          </option>
        ))}
      </select>
    </label>
  );
}
export function Welcome({
  lang,
  setup,
  folder,
  enter,
}: {
  lang: number;
  setup: () => void;
  folder: () => void;
  enter: () => void;
}) {
  const t = L(lang);
  return (
    <section className="welcome">
      <div className="brand">
        <i>
          <Icon name="logo" size={32} />
        </i>
        Aether
      </div>
      <h1>{t("从这里开始", "從這裡開始", "Get started")}</h1>
      <p>
        {t(
          "连接自己的模型服务，或打开本地文件夹。",
          "連接自己的模型服務，或開啟本機資料夾。",
          "Connect a model provider or open a local folder.",
        )}
      </p>
      <div className="choices">
        <button onClick={setup}>
          <i>
            <Icon name="Plug" size={24} />
          </i>
          <strong>{t("配置模型", "設定模型", "Connect a model")}</strong>
          <span>
            {t(
              "填写 API 地址和密钥，测试连接并选择模型。",
              "輸入 API 位址和金鑰，測試連線並選擇模型。",
              "Enter your API URL and key, test the connection and pick a model.",
            )}
          </span>
          <Icon name="ChevronRight" />
        </button>
        <button onClick={folder}>
          <i>
            <Icon name="FolderOpen" size={24} />
          </i>
          <strong>
            {t("打开已有工作区", "開啟現有工作區", "Open a workspace")}
          </strong>
          <span>
            {t(
              "在文件夹中开始会话。不会自动上传文件。",
              "在資料夾中開始對話。不會自動上傳檔案。",
              "Start a chat in a folder. Files stay local until you share them.",
            )}
          </span>
          <Icon name="ChevronRight" />
        </button>
      </div>
      <button className="link" onClick={enter}>
        {t(
          "浏览本地历史与设置",
          "瀏覽本機記錄和設定",
          "Browse history and settings",
        )}
      </button>
    </section>
  );
}
