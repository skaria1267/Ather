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
  const handle = useRef(""),
    input = useRef<HTMLInputElement>(null);
  function discard() {
    if (handle.current)
      void invoke("discard_key", { handle: handle.current }).catch(() => {});
    handle.current = "";
  }
  useEffect(() => () => discard(), []);
  const patch = (x: Partial<Provider>) => {
    if (
      "base" in x ||
      "protocol" in x ||
      "raw" in x ||
      "auth" in x ||
      "header" in x ||
      (x.extra && x.extra.proxy !== p.extra?.proxy)
    )
      discard();

    set({ ...p, ...x });
    fail("");
    test(false);
  };
  const extra = p.extra || {},
    selected = model.trim();
  function change(extraPatch: Partial<NonNullable<Provider["extra"]>>) {
    patch({ extra: { ...extra, ...extraPatch } });
  }
  function toggle(field: "favorites" | "disabled", id: string) {
    const a = extra[field] || [];
    set({
      ...p,
      extra: {
        ...extra,
        [field]: a.includes(id) ? a.filter((x) => x !== id) : [...a, id],
      },
    });
  }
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
  async function next() {
    if (step === 1) {
      const value = input.current?.value.trim() || "";
      if (
        !value &&
        !handle.current &&
        (!current || current.missingKey) &&
        p.auth !== "none"
      ) {
        fail("key");
        return;
      }
      if (
        current &&
        (p.base !== current.base ||
          p.extra?.proxy !== current.extra?.proxy ||
          p.raw !== current.raw) &&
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
      if (value && p.auth !== "none") {
        wait(true);
        try {
          handle.current = await invoke<string>("stage_key", { p, value });
          if (input.current) input.current.value = "";
          show(false);
        } catch (e) {
          fail(String(e));
          return;
        } finally {
          wait(false);
        }
      }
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
        key: handle.current,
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
  const [report, reportTest] = useState("");
  async function probe(feature: "image" | "tools") {
    if (
      !confirm(
        t(
          "将发送一次非流式测试请求，可能计费。仅发送内置样例，不带会话内容。",
          "將傳送一次非串流測試請求，可能計費。僅傳送內建範例，不含對話內容。",
          "Send one potentially billable test request using only sample data?",
        ) +
          "\n" +
          url +
          "\n" +
          selected,
      )
    )
      return;
    wait(true);
    fail("");
    reportTest("");
    try {
      const ok = await invoke<boolean>("probe", {
        p,
        model: selected,
        key: handle.current,
        feature,
      });
      if (ok)
        set({
          ...p,
          extra: {
            ...extra,
            caps: {
              ...extra.caps,
              [selected]: { ...extra.caps?.[selected], [feature]: "yes" },
            },
          },
        });
      reportTest(
        selected +
          " · " +
          feature +
          " · " +
          (ok
            ? t("样例通过", "範例通過", "Sample passed")
            : t(
                "未能验证，保留原设置",
                "未能驗證，保留原設定",
                "Unverified. Previous setting kept.",
              )),
      );
    } catch (e) {
      fail(String(e));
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
      await invoke("configure", { p: data, key: handle.current });
      handle.current = "";
      complete({ ...data, missingKey: false });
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
                  defaultValue=""
                  autoComplete="off"
                  type={visible ? "text" : "password"}
                  placeholder={
                    handle.current
                      ? t(
                          "已临时加密，留空沿用",
                          "已暫時加密，留空沿用",
                          "Staged. Leave blank to keep",
                        )
                      : current && !current.missingKey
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
                  {["break5", "break60"].map((key, i) => (
                    <option key={key} value={key}>
                      {t(
                        "断点 · 系统与上一轮文本",
                        "斷點 · 系統與上一輪文字",
                        "Breakpoints · system and previous text",
                      )}{" "}
                      · {i ? "1 h" : "5 min"}
                    </option>
                  ))}
                </>
              ) : (
                <>
                  <option value="opt">
                    {t(
                      "客户端优化，上游自行决定",
                      "用戶端最佳化，由上游決定",
                      "Cache key, subject to provider support",
                    )}
                  </option>
                  <option value="24h">
                    24 h ·{" "}
                    {t(
                      "仅适用支持延长缓存的模型",
                      "僅適用支援延長快取的模型",
                      "Requires extended cache support",
                    )}
                  </option>
                </>
              )}
            </select>
          </label>
          <details className="advanced">
            <summary>
              {t(
                "高级连接与计费",
                "進階連線與計費",
                "Advanced connection and pricing",
              )}
            </summary>
            <label>
              {t(
                "模型列表路径，仅限同一站点",
                "模型清單路徑，僅限同一網站",
                "Model list path on the same origin",
              )}
              <input
                value={extra.modelsPath || ""}
                onChange={(e) => change({ modelsPath: e.target.value.trim() })}
                placeholder="/v1/models"
              />
            </label>
            <label>
              {t(
                "代理地址，不含账号密码",
                "代理位址，不含帳號密碼",
                "Proxy URL without credentials",
              )}
              <input
                value={extra.proxy || ""}
                onChange={(e) => change({ proxy: e.target.value.trim() })}
                placeholder="http://127.0.0.1:7890"
              />
            </label>
            <label>
              {t(
                "超时秒数，5 至 600",
                "逾時秒數，5 至 600",
                "Timeout in seconds, 5 to 600",
              )}
              <input
                type="number"
                min={5}
                max={600}
                value={extra.timeout ?? ""}
                onChange={(e) =>
                  change({
                    timeout: e.target.value
                      ? Number(e.target.value)
                      : undefined,
                  })
                }
              />
            </label>
            <label>
              {t(
                "附加请求头，不要填写密钥",
                "附加請求標頭，請勿填寫金鑰",
                "Additional headers without credentials",
              )}
              <textarea
                rows={2}
                placeholder='{"X-Title":"Aether"}'
                value={extra.headers || ""}
                onChange={(e) => change({ headers: e.target.value })}
              />
            </label>
            <label>
              {t("请求参数", "請求參數", "Request parameters")}
              <textarea
                rows={3}
                placeholder='{"temperature":0.7}'
                value={extra.body || ""}
                onChange={(e) => change({ body: e.target.value })}
              />
            </label>
            <label className="row">
              <input
                type="checkbox"
                checked={extra.tags !== false}
                onChange={(e) => change({ tags: e.target.checked })}
              />
              {t(
                "解析正文开头的 think 标签",
                "解析正文開頭的 think 標籤",
                "Parse leading think tags",
              )}
            </label>
            <label>
              {t(
                "历史预算，估算 Token 数，留空不压缩",
                "歷史預算，估算 Token 數，留空不壓縮",
                "Estimated history token budget, empty for unlimited",
              )}
              <input
                type="number"
                min={0}
                value={extra.context ?? ""}
                onChange={(e) =>
                  change({
                    context: e.target.value
                      ? Number(e.target.value)
                      : undefined,
                  })
                }
              />
            </label>
            <label>
              {t(
                "每百万 Token 美元单价，依次为输入、输出、缓存读、缓存写",
                "每百萬 Token 美元單價，依序為輸入、輸出、快取讀、快取寫",
                "USD per million tokens for input, output, cache read, cache write",
              )}
              <input
                placeholder="2,8,0.2,2.5"
                value={extra.rates || ""}
                onChange={(e) => change({ rates: e.target.value })}
              />
            </label>
          </details>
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
              disabled={busy}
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
                <div className="row modelItem" key={m}>
                  <button
                    className="row option"
                    disabled={busy || !!extra.disabled?.includes(m)}
                    onClick={() => pick(m)}
                  >
                    {m}
                    {model === m && <Icon name="Check" />}
                  </button>
                  <button
                    aria-pressed={!!extra.favorites?.includes(m)}
                    onClick={() => toggle("favorites", m)}
                  >
                    {extra.favorites?.includes(m)
                      ? t("已收藏", "已收藏", "Favorite")
                      : t("收藏", "收藏", "Star")}
                  </button>
                  <button
                    disabled={selected === m && !extra.disabled?.includes(m)}
                    onClick={() => toggle("disabled", m)}
                  >
                    {extra.disabled?.includes(m)
                      ? t("启用", "啟用", "Enable")
                      : t("禁用", "停用", "Disable")}
                  </button>
                </div>
              ))}
          </div>
          {selected && (
            <details className="advanced">
              <summary>
                {t(
                  "手动设置当前模型能力",
                  "手動設定目前模型能力",
                  "Override selected model capabilities",
                )}
              </summary>
              <label>
                {t(
                  "此模型的历史预算，留空沿用供应商，0 不限",
                  "此模型的歷史預算，留空沿用供應商，0 不限",
                  "History tokens for this model, blank to inherit, 0 for unlimited",
                )}
                <input
                  type="number"
                  min={0}
                  placeholder={String(extra.context || 0)}
                  value={extra.modelContext?.[selected] ?? ""}
                  onChange={(e) => {
                    const modelContext = { ...extra.modelContext };
                    if (e.target.value === "") delete modelContext[selected];
                    else
                      modelContext[selected] = Math.max(
                        0,
                        Math.floor(Number(e.target.value)),
                      );
                    set({ ...p, extra: { ...extra, modelContext } });
                  }}
                />
              </label>
              {Object.entries({
                image: t("图片", "圖片", "Image"),
                tools: t("工具", "工具", "Tools"),
                thinking: t(
                  "思考强度调节",
                  "思考強度調整",
                  "Reasoning controls",
                ),
                cache: t("缓存", "快取", "Cache"),
                web: t("搜索", "搜尋", "Search"),
              }).map(([key, title]) => (
                <label key={key}>
                  {title}
                  <select
                    value={extra.caps?.[selected]?.[key] || ""}
                    onChange={(e) =>
                      set({
                        ...p,
                        extra: {
                          ...extra,
                          caps: {
                            ...extra.caps,
                            [selected]: {
                              ...extra.caps?.[selected],
                              [key]: e.target.value,
                            },
                          },
                        },
                      })
                    }
                  >
                    <option value="">{t("未知", "未知", "Unknown")}</option>
                    <option value="yes">
                      {t("可用", "可用", "Supported")}
                    </option>
                    <option value="no">
                      {t("不可用", "無法使用", "Unsupported")}
                    </option>
                  </select>
                </label>
              ))}
              <div className="row">
                <button disabled={busy} onClick={() => probe("image")}>
                  {t("测试图片识别", "測試圖片辨識", "Test vision")}
                </button>
                <button disabled={busy} onClick={() => probe("tools")}>
                  {t("测试工具调用", "測試工具呼叫", "Test tool calls")}
                </button>
              </div>
              <small aria-live="polite">{report}</small>
            </details>
          )}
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
            (step === 3 && (!selected || !!extra.disabled?.includes(selected)))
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
