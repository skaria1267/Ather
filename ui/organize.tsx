import React, { useState } from "react";
import {
  Data,
  Thread,
  Message,
  Provider,
  Project,
  uuid,
  clean,
  invoke,
} from "./lib";
import { Icon, L } from "./base";
import { trimHistory, Export } from "./controls";
type T = ReturnType<typeof L>;
type Update = (patch: Partial<Data>) => void;
export function WorkspaceList({
  d,
  threads,
  row,
  start,
  update,
  unlink,
  busy,
  t,
}: {
  d: Data;
  threads: Thread[];
  row: (x: Thread) => React.ReactNode;
  start: (path: string) => void;
  update: Update;
  unlink: (path: string) => void;
  busy: boolean;
  t: T;
}) {
  const paths = Array.from(
    new Set([
      ...threads.map((x) => x.folder).filter((x): x is string => !!x),
      ...Object.keys(d.projects || {}),
    ]),
  );
  const [edit, select] = useState("");
  const [label, type] = useState("");
  return paths.length ? (
    <>
      <h3>{t("工作区", "工作區", "Workspaces")}</h3>
      {paths.map((path) => {
        const ws = d.projects?.[path] || {};
        const apply = (delta: Project) =>
          update({ projects: { ...d.projects, [path]: { ...ws, ...delta } } });
        const name = ws.label || path.split(/[\\/]/).pop() || path;
        const children = threads.filter((x) => x.folder === path && !x.pin);
        return (
          <section key={path} className="workspace">
            <div className="row">
              <button
                className="item"
                title={path}
                onClick={() => apply({ closed: !ws.closed })}
                aria-expanded={!ws.closed}
              >
                <Icon name={ws.closed ? "ChevronRight" : "ChevronDown"} />
                <Icon name="Folder" />
                <span>{name}</span>
              </button>
              <button
                title={t("在此新建聊天", "在此新增對話", "New workspace chat")}
                aria-label={t(
                  "在此新建聊天",
                  "在此新增對話",
                  "New workspace chat",
                )}
                onClick={() => {
                  if (ws.closed) apply({ closed: false });
                  start(path);
                }}
              >
                <Icon name="Plus" />
              </button>
              <button
                title={t("工作区设置", "工作區設定", "Workspace settings")}
                aria-label={t("工作区设置", "工作區設定", "Workspace settings")}
                onClick={() => {
                  select(edit === path ? "" : path);
                  type(name);
                }}
              >
                <Icon name="Settings2" />
              </button>
            </div>
            {edit === path && (
              <div className="workspace-edit">
                <small>{path}</small>
                <input
                  value={label}
                  maxLength={80}
                  onChange={(e) => type(e.target.value)}
                  aria-label={t("显示名称", "顯示名稱", "Display name")}
                />
                <button
                  onClick={() => {
                    apply({ label: clean(label, 80) });
                    select("");
                  }}
                >
                  {t("保存名称", "儲存名稱", "Save name")}
                </button>
                <button
                  onClick={() =>
                    invoke("show_folder", { folder: path }).catch(() =>
                      alert(
                        t("找不到文件夹", "找不到資料夾", "Folder not found"),
                      ),
                    )
                  }
                >
                  {t("打开目录", "開啟目錄", "Reveal folder")}
                </button>
                <button
                  disabled={busy}
                  className="danger"
                  onClick={() => unlink(path)}
                >
                  {t("解除全部关联", "解除所有關聯", "Unlink all chats")}
                </button>
              </div>
            )}
            {!ws.closed && <div className="children">{children.map(row)}</div>}
          </section>
        );
      })}
    </>
  ) : null;
}
export function Presets({
  d,
  c,
  update,
  t,
  select,
  fail,
}: {
  d: Data;
  c: Thread;
  update: Update;
  t: T;
  select: (id: string) => void;
  fail: (err: unknown) => void;
}) {
  const [name, set] = useState("");
  const all = d.presets || [],
    x = d.prefs || {};
  function save() {
    const n = clean(name, 50);
    if (!n) return;
    const entry = {
      name: n,
      id: uuid(),
      updated: Date.now(),
      prompt: d.prompt,
      blocks: x.blocks || [],
      workspace: x.workspace,
      custom: x.custom,
    };
    update({ presets: [entry, ...all] });
    set("");
    select(entry.id);
  }
  return (
    <details className="pref">
      <summary>
        {t("会话提示词预设", "對話提示詞預設", "Chat presets")} · {all.length}
      </summary>
      <small>
        {t(
          "保存全局提示词、模块及工作区说明的副本。继续修改时先载入编辑器，另存为新版本。",
          "儲存全域提示詞、模組及工作區說明的副本。修改時先載入編輯器，另存新版本。",
          "Save a copy of the global prompt, modules and workspace instructions. Load a copy to edit and save a new version.",
        )}
      </small>
      <div className="row">
        <input
          value={name}
          onChange={(e) => set(e.target.value)}
          placeholder={t("预设名称", "預設名稱", "Preset name")}
        />
        <button disabled={!name.trim()} onClick={save}>
          {t("保存并使用", "儲存並使用", "Save and apply")}
        </button>
      </div>
      <button onClick={() => select("")}>
        {t("使用当前编辑器内容", "使用目前編輯器內容", "Use live editor")}
      </button>
      {all.map((p) => (
        <div key={p.id} className="jobcard">
          <b>{p.name}</b> <small>{new Date(p.updated).toLocaleString()}</small>
          <div className="row wrap">
            <button onClick={() => select(p.id)}>
              {c.preset === p.id
                ? t("当前", "目前", "Active")
                : t("使用", "使用", "Apply")}
            </button>
            <button
              onClick={() => {
                if (
                  confirm(
                    t(
                      "用此预设替换全局编辑器内容？",
                      "使用此預設取代全域編輯器內容？",
                      "Replace live editor contents?",
                    ),
                  )
                ) {
                  update({
                    prompt: p.prompt,
                    prefs: {
                      ...x,
                      custom: p.custom,
                      workspace: p.workspace,
                      blocks: p.blocks,
                    },
                  });
                  select("");
                  set(p.name);
                }
              }}
            >
              {t("载入编辑器", "載入編輯器", "Load for editing")}
            </button>
            <button
              className="danger"
              onClick={() => {
                if (
                  confirm(
                    t(
                      "删除后，引用它的会话将使用全局设置。继续？",
                      "刪除後，使用它的對話將使用全域設定。繼續？",
                      "Delete and revert linked chats to global settings?",
                    ),
                  )
                )
                  update({ presets: all.filter((a) => a !== p) });
              }}
            >
              {t("删除", "刪除", "Delete")}
            </button>
          </div>
          <Export name="Aether-preset" t={t} data={p} fail={fail} />
        </div>
      ))}
    </details>
  );
}
export type Target = { provider: Provider; model: string; index?: number };
export function Transfer({
  c,
  target,
  t,
  apply,
  cancel,
}: {
  c: Thread;
  target: Target;
  t: T;
  apply: (summary?: string) => void;
  cancel: () => void;
}) {
  const { provider: p, model, index } = target;
  const history = c.messages.slice(0, index ?? c.messages.length);
  const plan = trimHistory({ ...c, model }, history, p);
  const files = history.filter((m) => m.fileText).length,
    images = history.reduce(
      (sum, m) => sum + (m.image ? 1 + (m.moreImages?.length || 0) : 0),
      0,
    ),
    tools = history
      .flatMap((m) => m.logs || [])
      .filter((e) => e.kind === "input").length;
  const [summary, set] = useState(
    history
      .filter((m) => m.role === "user" && !m.fileText && !m.image)
      .map((m) => m.text.slice(0, 90))
      .slice(-5)
      .join("\n"),
  );
  return (
    <div className="transfer">
      <h3>{t("数据去向", "資料傳送位置", "Destination")}</h3>
      <b>
        {p.name} · {model}
      </b>
      <p>{p.base}</p>
      <p>
        {t("将发送的历史正文", "將傳送的歷史正文", "History sent")}{" "}
        {plan.history.length} · {t("含附件文字", "含附件文字", "File texts")}{" "}
        {files} · {t("图片", "圖片", "Images")} {images}
      </p>
      <p>
        {t("历史读取记录", "歷史讀取記錄", "File reads")} {tools} ·{" "}
        {t(
          "正文可能引用文件内容。工具日志与思考不迁移。更换供应商会清除项目规则选择及联网开关，缓存可能无法复用。",
          "正文可能引用檔案內容。工具記錄與思考不移轉。更換供應商將清除專案規則選擇及連網開關，快取可能無法重用。",
          "Replies can contain file data. Tool logs and reasoning stay local. Changing provider clears project rule selection and web access. Cache reuse may change.",
        )}
      </p>
      {!!plan.cut && (
        <details>
          <summary>
            {t("将摘录旧消息", "將摘錄舊訊息", "Earlier messages condensed")}{" "}
            {plan.cut}
          </summary>
          <pre>{plan.outline}</pre>
        </details>
      )}
      <details>
        <summary>
          {t(
            "仅带可编辑的本地摘录新建分支",
            "僅使用可編輯的本機摘錄建立分支",
            "Branch with editable local excerpts only",
          )}
        </summary>
        <textarea
          rows={5}
          value={summary}
          onChange={(e) => set(e.target.value)}
        />
        <small>
          {t(
            "不带原始历史、草稿、图片或工作区。分支建立后再手动发送。",
            "不含原始記錄、草稿、圖片或工作區。建立分支後再手動傳送。",
            "No history, draft, images or workspace. Review and send manually.",
          )}
        </small>
        <button disabled={!summary.trim()} onClick={() => apply(summary)}>
          {t("创建摘录分支", "建立摘錄分支", "Create excerpt branch")}
        </button>
      </details>
      <footer>
        <button onClick={cancel}>{t("取消", "取消", "Cancel")}</button>
        <button className="primary" onClick={() => apply()}>
          {index != null
            ? t(
                "新分支中重新生成",
                "在新分支中重新產生",
                "Regenerate in new branch",
              )
            : t("确认切换", "確認切換", "Confirm switch")}
        </button>
      </footer>
    </div>
  );
}
export function matches(m: Message, q: string) {
  return [
    m.text,
    m.model,
    m.source,
    ...(m.logs || []).map((e) => e.file?.path || e.path),
  ]
    .join(" ")
    .toLowerCase()
    .includes(q.toLowerCase());
}
export function Resize({
  side,
  d,
  update,
  t,
}: {
  side: "left" | "right";
  d: Data;
  update: Update;
  t: T;
}) {
  const a = d.appearance || {},
    left = side === "left";
  const width = a[side] || (left ? 260 : 400);
  const adjust = (n: number) =>
    update({
      appearance: {
        ...a,
        [side]: Math.max(
          left ? 220 : 320,
          Math.min(left ? 360 : innerWidth / 2, n),
        ),
      },
    });
  return (
    <div
      className="resize"
      role="separator"
      tabIndex={0}
      aria-orientation="vertical"
      aria-label={
        left
          ? t("导航宽度", "導覽寬度", "Sidebar width")
          : t("面板宽度", "面板寬度", "Panel width")
      }
      aria-valuenow={width}
      onKeyDown={(e) => {
        if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
          e.preventDefault();
          adjust(width + ((e.key === "ArrowLeft") === left ? -8 : 8));
        }
      }}
      onPointerDown={(e) => e.currentTarget.setPointerCapture(e.pointerId)}
      onPointerUp={(e) => {
        if (e.currentTarget.hasPointerCapture(e.pointerId)) {
          adjust(left ? e.clientX : innerWidth - e.clientX);
          e.currentTarget.releasePointerCapture(e.pointerId);
        }
      }}
      onPointerMove={(e) => {
        if (e.currentTarget.hasPointerCapture(e.pointerId))
          document.documentElement.style.setProperty(
            "--" + side,
            (left ? e.clientX : innerWidth - e.clientX) + "px",
          );
      }}
    />
  );
}
