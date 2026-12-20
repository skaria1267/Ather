import React, { useState } from "react";
import { Data, Thread, Provider, invoke, uuid } from "./lib";
import { Icon, L } from "./base";
import { Export } from "./controls";
type T = ReturnType<typeof L>;
export function LocalData({
  d,
  c,
  ps,
  update,
  forget,
  t,
  fail,
  busy,
}: {
  d: Data;
  c: Thread;
  ps: Provider[];
  update: (v: Partial<Data>) => void;
  forget: (id: string) => void;
  t: T;
  fail: (err: unknown) => void;
  busy: boolean;
}) {
  const [info, show] = useState<{
    path: string;
    count: number;
    bytes: number;
    version: string;
  }>();
  const [msg, set] = useState("");
  const active = ps.find((p) => p.id === c.provider);
  const imageCount = c.messages.reduce(
    (n, m) => n + (m.image ? 1 + (m.moreImages?.length || 0) : 0),
    0,
  );
  async function importPreset(file: File) {
    try {
      if (file.size > 512 * 1024) throw "size";
      const p = JSON.parse(await file.text());
      const blocks = Array.isArray(p) ? p : p.blocks;
      if (
        !Array.isArray(blocks) ||
        blocks.length > 100 ||
        !blocks.every(
          (x) => typeof x?.name === "string" && typeof x.body === "string",
        )
      )
        throw "format";
      const preset = {
        id: uuid(),
        name: typeof p.name === "string" ? p.name.slice(0, 50) : file.name,
        updated: Date.now(),
        prompt: typeof p.prompt === "string" ? p.prompt : "",
        blocks: blocks.map((b) => ({
          id: uuid(),
          name: b.name,
          body: b.body,
          enabled: b.enabled === true,
          workspace: b.workspace === true,
        })),
        custom: typeof p.custom === "string" ? p.custom : "",
        workspace: ["off", "default", "custom"].includes(p.workspace)
          ? p.workspace
          : "default",
      };
      update({ presets: [preset, ...(d.presets || [])] });
      set(
        t(
          "预设已导入，尚未启用",
          "預設已匯入，尚未啟用",
          "Preset imported, inactive",
        ),
      );
    } catch (e) {
      fail(typeof e === "string" ? e : "format");
    }
  }
  return (
    <details
      open
      className="pref"
      onToggle={(e) => {
        if (e.currentTarget.open)
          invoke<NonNullable<typeof info>>("data_info").then(show).catch(fail);
      }}
    >
      <summary>
        {t("数据管理与关于", "資料管理與關於", "Data and about")}
      </summary>
      {info && (
        <div className="jobcard">
          <b>Aether {info.version} · Windows x64</b>
          <small>{info.path}</small>
          <p>
            SQLite · {(info.bytes / 1048576).toFixed(1)} MiB · {info.count}{" "}
            {t("张独立图片", "張獨立圖片", "unique images")}
          </p>
          <button
            onClick={() =>
              invoke("show_folder", { folder: info.path }).catch(fail)
            }
          >
            <Icon name="FolderOpen" />
            {t("打开数据目录", "開啟資料目錄", "Open data folder")}
          </button>
        </div>
      )}
      <h3>{t("导入提示词预设", "匯入提示詞預設", "Import prompt preset")}</h3>
      <input
        type="file"
        accept="application/json,.json"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) void importPreset(file);
          e.target.value = "";
        }}
      />
      <small role="status">{msg}</small>
      <h3>
        {t(
          "导出偏好和服务列表",
          "匯出偏好及服務清單",
          "Export preferences and providers",
        )}
      </h3>
      <small>
        {t(
          "排除凭据、附加请求头、代理、提示词、聊天与日志。",
          "排除憑證、附加標頭、代理、提示詞、對話與記錄。",
          "Omits credentials, headers, proxies, prompts, chats and logs.",
        )}
      </small>
      <Export
        name="Aether-config"
        fail={fail}
        t={t}
        data={{
          lang: d.lang,
          theme: d.theme,
          appearance: d.appearance,
          auto: d.auto,
          providers: ps.map(
            ({ name, protocol, models, auth, stream, cache, base, extra }) => ({
              name,
              protocol,
              models,
              auth,
              stream,
              cache,
              origin: new URL(base).origin,
              modelsConfig: {
                disabled: extra?.disabled,
                favorites: extra?.favorites,
                caps: extra?.caps,
                rates: extra?.rates,
              },
            }),
          ),
        }}
      />
      <h3>{t("凭据", "憑證", "Credentials")}</h3>
      {ps
        .filter((a) => a.auth !== "none")
        .map((a) => (
          <div key={a.id} className="row">
            <span>{a.name}</span>
            <div className="grow" />
            <button
              className="danger"
              disabled={busy || a.missingKey}
              onClick={async () => {
                if (
                  !confirm(
                    t(
                      "清除该供应商的密钥和读取授权？",
                      "清除此供應商金鑰與讀取授權？",
                      "Clear credential and file grants?",
                    ),
                  )
                )
                  return;
                try {
                  await invoke("clear_key", { id: a.id });
                  forget(a.id);
                } catch (e) {
                  fail(e);
                }
              }}
            >
              {a.missingKey
                ? t("缺少密钥", "缺少金鑰", "No credential")
                : t("删除密钥", "刪除金鑰", "Remove credential")}
            </button>
          </div>
        ))}
      <h3>
        {t("当前会话", "目前對話", "Current chat")} · {active?.name}
      </h3>
      <small>
        {t(
          "仅导出正文，可能包含文件内容，请先核对。",
          "僅匯出正文，可能包含檔案內容，請先核對。",
          "Text export can include file contents. Review before saving.",
        )}
      </small>
      <Export
        name="Aether-chat"
        t={t}
        fail={fail}
        data={{
          title: c.title,
          messages: c.messages.map(({ role, text, model, source }) => ({
            role,
            text,
            model,
            source,
          })),
        }}
      />
      <button
        className="danger"
        disabled={busy || !imageCount}
        onClick={() => {
          if (
            confirm(
              t(
                "删除本分支历史图片？其他分支不受影响。",
                "刪除此分支記錄圖片？其他分支不受影響。",
                "Remove historical images from this branch only?",
              ),
            )
          )
            update({
              threads: d.threads.map((x) =>
                x.id === c.id
                  ? {
                      ...x,
                      compression: undefined,
                      messages: x.messages.map((m) => ({
                        ...m,
                        image: "",
                        moreImages: [],
                      })),
                    }
                  : x,
              ),
            });
        }}
      >
        {t("清理本分支图片", "清除此分支圖片", "Clear branch images")} (
        {imageCount})
      </button>
    </details>
  );
}
