import React, { useEffect, useRef, useState } from "react";
import { Provider, invoke, errorText, protocols, emptyProvider } from "./lib";
import { Icon, L } from "./base";
export default function Wizard({
  lang,
  current,
  close,
  complete,
}: {
  lang: number;
  current?: Provider;
  close: () => void;
  complete: (p: Provider) => void;
}) {
  const t = L(lang),
    [p, set] = useState(current || emptyProvider),
    [step, go] = useState(0),
    [url, resolved] = useState(""),
    [err, fail] = useState(""),
    [busy, wait] = useState(false),
    [visible, show] = useState(false),
    [models, list] = useState<string[]>(current?.models || []),
    [model, pick] = useState(current?.models[0] || ""),
    [query, search] = useState(""),
    [tested, test] = useState(false),
    [latency, ms] = useState(0);
  const secret = useRef(""),
    input = useRef<HTMLInputElement>(null);
  const patch = (x: Partial<Provider>) => {
    set({ ...p, ...x });
    fail("");
    test(false);
  };
  useEffect(() => {
    let active = true;
    resolved("");
    invoke<string>("resolve", { p })
      .then((x) => active && resolved(x))
      .catch((e) => active && fail(String(e)));
    return () => {
      active = false;
    };
  }, [p]);
  function next() {
    if (step === 1) {
      secret.current = input.current?.value.trim() || "";
      if (!secret.current && !current && p.auth !== "none") {
        fail("key");
        return;
      }
      if (
        current &&
        p.base !== current.base &&
        !confirm(
          t(
            "密钥将发送到以下地址。已有会话后续也会将历史和图片发到这里，确认继续？",
            "金鑰將傳送至以下位址。現有對話之後也會將記錄和圖片傳送至此，確認繼續？",
            "Send credentials here? Future requests from existing chats will send their history and images here too.",
          ) +
            "\n" +
            url,
        )
      )
        return;
    }
    fail("");
    go(step + 1);
  }
  async function check() {
    wait(true);
    fail("");
    const start = performance.now();
    try {
      const found = await invoke<string[]>("models", {
        p,
        key: secret.current,
      });
      list([...new Set([...p.models, ...found])]);
      ms(Math.round(performance.now() - start));
      test(true);
      if (!model) pick(found[0] || "");
    } catch (e) {
      fail(String(e));
      test(["HTTP 404", "HTTP 405", "format"].includes(String(e)));
    } finally {
      wait(false);
    }
  }
  async function save() {
    const data = {
      ...p,
      models: [...new Set([model.trim(), ...models])].filter(Boolean),
    };
    wait(true);
    try {
      await invoke("configure", { p: data, key: secret.current });
      secret.current = "";
      complete(data);
    } catch (e) {
      fail(String(e));
      wait(false);
    }
  }
  const labels = [
    t("协议", "協定", "Protocol"),
    t("地址与密钥", "位址與金鑰", "Credentials"),
    t("测试连接", "測試連線", "Connection"),
    t("选择模型", "選擇模型", "Model"),
  ];
  return (
    <section className="modal wizard" role="dialog" aria-modal="true">
      <h2>{t("连接模型服务", "連接模型服務", "Connect a provider")}</h2>
      <div className="steps">
        {labels.map((x, i) => (
          <span key={x} className={step >= i ? "active" : ""}>
            <b>{i + 1}</b>
            {x}
          </span>
        ))}
      </div>
      {step === 0 &&
        Object.entries(protocols).map(([s, label]) => (
          <button
            key={s}
            className={"row option " + (p.protocol === s ? "selected" : "")}
            onClick={() => {
              if (s !== p.protocol) {
                list([]);
                pick("");
                patch({
                  protocol: s,
                  models: [],
                  auth: s === "claude" ? "x-api-key" : "bearer",
                  cache: "default",
                });
              }
            }}
          >
            <Icon name="Plug" />
            {label}
            {p.protocol === s && <Icon name="Check" />}
          </button>
        ))}
      {step === 1 && (
        <>
          <label>
            {t("供应商名称", "供應商名稱", "Provider name")}
            <input
              autoFocus
              value={p.name}
              onChange={(e) => patch({ name: e.target.value })}
            />
          </label>
          <label>
            {t("基础地址", "基礎位址", "Base URL")}
            <input
              placeholder="https://api.example.com/v1"
              value={p.base}
              onChange={(e) => patch({ base: e.target.value.trim() })}
            />
          </label>
          {url && <small>POST {url}</small>}
          <label>
            {t("认证方式", "驗證方式", "Authentication")}
            <select
              value={p.auth}
              onChange={(e) => patch({ auth: e.target.value })}
            >
              <option value="bearer">Bearer</option>
              <option>x-api-key</option>
              <option value="custom">
                {t("自定义头", "自訂標頭", "Custom header")}
              </option>
              <option value="none">{t("无密钥", "無金鑰", "No key")}</option>
            </select>
          </label>
          {p.auth === "custom" && (
            <input
              aria-label="X-Header"
              value={p.header}
              onChange={(e) => patch({ header: e.target.value })}
            />
          )}
          {p.auth !== "none" && (
            <label>
              API Key
              <div className="row">
                <input
                  ref={input}
                  defaultValue={secret.current}
                  autoComplete="off"
                  type={visible ? "text" : "password"}
                  placeholder={
                    current
                      ? t(
                          "留空保留原密钥",
                          "留空保留原金鑰",
                          "Leave empty to keep key",
                        )
                      : ""
                  }
                />
                <button
                  title={t("显示或隐藏", "顯示或隱藏", "Reveal or hide")}
                  onClick={() => show(!visible)}
                >
                  <Icon name={visible ? "EyeOff" : "Eye"} />
                </button>
              </div>
            </label>
          )}
          <label className="row">
            <input
              type="checkbox"
              checked={p.raw}
              onChange={(e) => patch({ raw: e.target.checked })}
            />
            {t(
              "直接使用原样请求地址",
              "直接使用原始請求位址",
              "Use exact URL for chat",
            )}
          </label>
          <label className="row">
            <input
              type="checkbox"
              checked={p.stream}
              onChange={(e) => patch({ stream: e.target.checked })}
            />
            {t("流式输出", "串流輸出", "Stream responses")}
          </label>
          <label>
            {t("提示词缓存", "提示詞快取", "Prompt caching")}
            <select
              value={p.cache}
              onChange={(e) => patch({ cache: e.target.value })}
            >
              <option value="default">
                {p.protocol === "claude"
                  ? t("关闭", "關閉", "Off")
                  : t("服务商默认", "服務商預設", "Provider default")}
              </option>
              {p.protocol === "claude" ? (
                <>
                  <option value="5m">5 min</option>
                  <option value="1h">1 h</option>
                </>
              ) : (
                <option value="opt">
                  {t(
                    "客户端优化，上游自行决定",
                    "用戶端最佳化，由上游決定",
                    "Cache key, subject to provider support",
                  )}
                </option>
              )}
            </select>
          </label>
        </>
      )}
      {step === 2 && (
        <>
          <small>{url}</small>
          <button className="row option" disabled={busy} onClick={check}>
            <Icon name="RefreshCw" />
            {busy
              ? t("连接中…", "連線中…", "Connecting…")
              : t(
                  "测试连接并刷新模型",
                  "測試連線並重新整理模型",
                  "Test connection and refresh models",
                )}
          </button>
          {tested && !err && (
            <p className="ok">
              {t("已连接", "已連線", "Connected")} · {latency} ms ·{" "}
              {models.length} {t("个模型", "個模型", "models")}
            </p>
          )}
          {tested && !models.length && (
            <p>
              {t(
                "列表不可用，下一步手动填写",
                "清單無法使用，下一步手動輸入",
                "List unavailable. Enter model manually next.",
              )}
            </p>
          )}
        </>
      )}
      {step === 3 && (
        <>
          <label>
            {t(
              "默认模型，可手动填写",
              "預設模型，可手動輸入",
              "Default model or enter an ID",
            )}
            <input
              autoFocus
              value={model}
              onChange={(e) => pick(e.target.value)}
            />
          </label>
          <input
            placeholder={t("搜索模型", "搜尋模型", "Find model")}
            value={query}
            onChange={(e) => search(e.target.value)}
          />
          <div className="scroll">
            {models
              .filter((m) => m.toLowerCase().includes(query.toLowerCase()))
              .map((m) => (
                <button className="row option" key={m} onClick={() => pick(m)}>
                  {m}
                  {model === m && <Icon name="Check" />}
                </button>
              ))}
          </div>
        </>
      )}
      {err && step > 0 && (
        <p className="danger" role="alert">
          {errorText(err, lang)}
        </p>
      )}
      <footer>
        <button disabled={busy} onClick={close}>
          {t("取消", "取消", "Cancel")}
        </button>
        <div className="grow" />
        {step > 0 && (
          <button
            disabled={busy}
            onClick={() => {
              fail("");
              go(step - 1);
            }}
          >
            {t("上一步", "上一步", "Back")}
          </button>
        )}
        <button
          className="primary"
          disabled={
            busy ||
            (step === 1 && (!url || !p.name.trim())) ||
            (step === 2 && !tested) ||
            (step === 3 && !model.trim())
          }
          onClick={step === 3 ? save : next}
        >
          {step === 3
            ? t("保存并开始聊天", "儲存並開始對話", "Save and start chat")
            : t("下一步", "下一步", "Next")}
        </button>
      </footer>
    </section>
  );
}
