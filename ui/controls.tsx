import React, { useEffect, useState } from "react";
import { open, save } from "@tauri-apps/plugin-dialog";
import { Thread, Provider, Data, Message, invoke, errorText } from "./lib";
import { L, Icon } from "./base";
import type { Log } from "./work";
type T = ReturnType<typeof L>;
type Err = (x: unknown) => void;
export function Undo({
  e,
  t,
  fail,
  onPath,
}: {
  e: Log;
  t: T;
  fail: Err;
  onPath: (name: string) => void;
}) {
  const [status, update] = useState(""),
    [diff, view] = useState<{ before: string; after: string; path: string }>(),
    [busy, set] = useState(false);
  async function action(name: string) {
    if (!e.change) return;
    if (
      name === "undo" &&
      !confirm(
        t(
          "确认撤销？文件若已变化会中止。",
          "確認復原？檔案若已變更將停止。",
          "Undo? Changes to the file will stop this action.",
        ),
      )
    )
      return;
    if (
      name === "apply" &&
      !confirm(
        t(
          "将保存快照后覆盖原件，确认继续？",
          "儲存快照後將覆寫原檔，確認繼續？",
          "Save a snapshot and replace the original?",
        ) +
          "\n" +
          diff?.path,
      )
    )
      return;
    set(true);
    try {
      if (name === "relocate") {
        const path = await open({ multiple: false, directory: false });
        if (path) {
          const v = await invoke<{ path: string }>("relocate", {
            id: e.change,
            path,
          });
          onPath(v.path);
          update("new");
        }
        return;
      }
      const r = await invoke<{
        state: string;
        path?: string;
        before: string;
        after: string;
      }>("change", { id: e.change, action: name });
      if (name === "diff") {
        view({ ...r, path: r.path || "" });
        return;
      }
      view(undefined);
      update(r.state || "new");
      if (r.path) onPath(r.path);
      if (name !== "status")
        window.dispatchEvent(new CustomEvent("changes", { detail: e.change }));
    } catch (err) {
      if (name !== "status") fail(err);
    } finally {
      set(false);
    }
  }
  useEffect(() => {
    action("status");
    const reload = (ev: Event) => {
      if ((ev as CustomEvent).detail === e.change) action("status");
    };
    window.addEventListener("changes", reload);
    return () => window.removeEventListener("changes", reload);
  }, [e.change]);
  if (!e.change) return null;
  return (
    <div className="row wrap">
      {status === "removed" ? (
        <button disabled={busy} onClick={() => action("restore")}>
          {t("恢复已撤销的成果", "還原已復原的成果", "Restore output")}
        </button>
      ) : (
        <>
          <button disabled={busy} onClick={() => action("undo")}>
            <Icon name="RotateCcw" />
            {status === "applied"
              ? t("恢复原件", "還原原檔", "Restore original")
              : t("撤销新建", "復原新增", "Undo creation")}
          </button>
          <button disabled={busy} onClick={() => action("relocate")}>
            {t(
              "在 outputs 重新定位",
              "在 outputs 重新定位",
              "Relocate in outputs",
            )}
          </button>
          {status === "new" && e.file?.original && (
            <button disabled={busy} onClick={() => action("diff")}>
              {t("对比原件", "比對原檔", "Compare original")}
            </button>
          )}
        </>
      )}
      {diff && (
        <div className="compare">
          <b>{diff.path}</b>
          <pre>{diff.before}</pre>
          <b>{e.file?.path}</b>
          <pre>{diff.after}</pre>
          <button
            className="red"
            disabled={busy}
            onClick={() => action("apply")}
          >
            {t("应用到原件", "套用至原檔", "Apply to original")}
          </button>
          <button onClick={() => view(undefined)}>
            {t("保留副本", "保留副本", "Keep copy")}
          </button>
        </div>
      )}
    </div>
  );
}
export function Grants({
  folder,
  t,
  fail,
  enabled,
}: {
  folder: string;
  t: T;
  fail: Err;
  enabled: boolean;
}) {
  const [list, set] = useState<{ id: number; path: string; base: string }[]>(
    [],
  );
  const load = (revoke?: number) =>
    invoke<typeof list>("permissions", { folder, revoke })
      .then(set)
      .catch(fail);
  useEffect(() => {
    if (enabled && folder) load();
  }, [folder, enabled]);
  return list.length ? (
    <details>
      <summary>
        {t("已记住的读取授权", "已記住的讀取授權", "Remembered permissions")}
      </summary>
      {list.map((x) => (
        <p key={x.id}>
          {x.path} · {x.base}{" "}
          <button disabled={!enabled} onClick={() => load(x.id)}>
            {t("撤销", "撤銷", "Revoke")}
          </button>
        </p>
      ))}
    </details>
  ) : null;
}
export function Recovery({
  c,
  t,
  busy,
  fail,
  resume,
}: {
  c: Thread;
  t: T;
  busy: boolean;
  fail: Err;
  resume: (s: string) => void;
}) {
  const [r, set] = useState<{
    uncertain?: string;
    model: string;
    provider: string;
    folder: string;
    files: { path: string; matches: boolean }[];
  } | null>();
  useEffect(() => {
    let active = true;
    set(null);
    if (!busy)
      invoke<NonNullable<typeof r>>("recover", { thread: c.id, dismiss: false })
        .then((x) => {
          if (active) set(x);
        })
        .catch(fail);
    return () => {
      active = false;
    };
  }, [c.id, c.folder, busy]);
  if (!r || busy) return null;
  const next =
    t(
      "仅核对上次中断的任务和下列输出，说明已完成和剩余步骤。不要重复写入。",
      "只核對上次中斷的工作和以下輸出，說明完成與剩餘步驟，不要重複寫入。",
      "Review interrupted work and these outputs in read-only mode. Describe completed and remaining steps without repeating writes.",
    ) +
    "\n" +
    JSON.stringify(r.files);
  return (
    <section className="jobcard approve">
      <b>
        {t(
          "任务未完成，请先核对",
          "工作未完成，請先核對",
          "Interrupted task. Verify first.",
        )}
      </b>
      <div>
        {r.uncertain && (
          <p className="danger">
            {t(
              "上次表单可能已提交，请先在网站核实。结束任务后才能重新发送。",
              "上次表單可能已提交，請先在網站核實。結束工作後才能重新傳送。",
              "The form may have been submitted. Verify on the site before ending this task or retrying.",
            )}{" "}
            {r.uncertain}
          </p>
        )}
        {r.files.map((f) => (
          <small key={f.path}>
            {f.path} ·{" "}
            {f.matches
              ? t("哈希一致", "雜湊一致", "Hash matched")
              : t("缺失或已变化", "遺失或已變更", "Missing or modified")}
          </small>
        ))}
      </div>
      <button
        disabled={
          !!r.uncertain ||
          r.provider !== c.provider ||
          r.model !== c.model ||
          c.folder !== r.folder
        }
        onClick={() => resume(next)}
      >
        {t("只读继续，不重放写入", "唯讀繼續，不重複寫入", "Resume read-only")}
      </button>
      <button
        onClick={() =>
          invoke("recover", { thread: c.id, dismiss: true })
            .then(() => set(null))
            .catch(fail)
        }
      >
        {t("结束任务", "結束工作", "End task")}
      </button>
    </section>
  );
}
export function Export({
  data,
  t,
  fail,
  name,
}: {
  data: unknown;
  t: T;
  fail: Err;
  name: string;
}) {
  const [ok, done] = useState(false);
  const write = async () => {
    try {
      const path = await save({ defaultPath: name + ".json" });
      if (path) {
        await invoke("export_json", { path, data });
        done(true);
      }
    } catch (err) {
      fail(err);
    }
  };
  return (
    <details>
      <summary>
        {t("预览并导出", "預覽並匯出", "Preview and export")} JSON
      </summary>
      <pre>{JSON.stringify(data, null, 2)}</pre>
      <button onClick={write}>
        {ok ? t("已保存", "已儲存", "Saved") : t("另存为", "另存為", "Save as")}
      </button>
    </details>
  );
}
export function diagnostics(m: Message) {
  return {
    protocol: m.protocol,
    model: m.model,
    status: m.status,
    error: m.error,
    request: m.requestId,
    latencyMs: m.latency,
    events: m.events,
    eventTypes: m.eventTypes,
    finish: m.finish,
    stream: m.stream,
    usage: m.usage,
    durationMs: m.ms,
    image: m.imageInfo,
    task: m.logs?.map(
      ({ kind, round, ms, time, allowed, error, name, usage }) => ({
        kind,
        round,
        ms,
        time,
        allowed,
        error,
        name,
        usage,
      }),
    ),
  };
}
export function trimHistory(c: Thread, messages: Message[], p?: Provider) {
  const actual = messages.filter((m) => !m.error && (m.text || m.image));
  const tokens = (m: Message) =>
    Math.ceil(m.text.length / 2) +
    (m.image ? 1800 * (1 + (m.moreImages?.length || 0)) : 8);
  const budget = Number(p?.extra?.context || 0);
  let total = actual.reduce((s, m) => s + tokens(m), 0),
    cut = 0,
    outline = "";
  if (budget > 0 && total > budget) {
    while (total > budget * 0.83 && cut < actual.length - 3) {
      const a = actual[cut],
        b = actual[cut + 1];
      if (a.role !== "user" || b.role !== "assistant" || a.pinned || b.pinned)
        break;
      total -= tokens(a) + tokens(b);
      outline +=
        [a, b]
          .map(
            (m) =>
              m.role + ": " + m.text.trim().replace(/\s+/g, " ").slice(0, 96),
          )
          .join("\n") + "\n";
      cut += 2;
    }
  }
  const kept = actual.slice(cut).map((m) => ({
    role: m.role,
    text: m.text,
    image: m.image || "",
    more_images: m.moreImages || [],
  }));
  if (cut && kept.length) {
    outline = outline.slice(-Math.min(3500, Math.ceil(budget * 0.2)));
    kept[0].text =
      "[Earlier excerpts]\n" + outline + "\n[Current]\n" + kept[0].text;
  }
  return { history: kept, cut, outline };
}
export function Charges({ c, t }: { c: Thread; t: T }) {
  const list = c.messages.filter((m) => m.role === "assistant" && !m.error),
    known = list.filter((m) => m.cost != null);
  if (!known.length)
    return (
      <small>
        {t(
          "未配置价格或缺少用量",
          "未設定價格或缺少用量",
          "No price or usage data",
        )}
      </small>
    );
  return (
    <div className="jobcard">
      {t("估算费用", "估計費用", "Estimated cost")} USD{" "}
      {known.reduce((s, m) => s + m.cost!, 0).toFixed(6)} · {known.length}/
      {list.length}
    </div>
  );
}
export function bill(p: Provider, usage?: Record<string, number>) {
  const price = p.extra?.rates?.split(",").map((v) => Number(v.trim()));
  if (
    !usage ||
    !price ||
    price.length !== 4 ||
    price.some((v) => !Number.isFinite(v) || v < 0)
  )
    return;
  const out = usage.output_tokens ?? usage.completion_tokens;
  const cached = usage.cached_tokens ?? usage.cache_read_input_tokens;
  const input = usage.prompt_tokens ?? usage.input_tokens;
  if (out == null || input == null || (cached == null && price[0] !== price[2]))
    return;
  const base = p.protocol === "claude" ? input : input - (cached || 0);
  return (
    (base * price[0] +
      out * price[1] +
      (cached || 0) * price[2] +
      (usage.cache_creation_input_tokens || 0) * price[3]) /
    1000000
  );
}

export function RateDelay({ until, t }: { until: number; t: T }) {
  const [now, set] = useState(Date.now);
  useEffect(() => {
    if (until <= Date.now()) return;
    const timer = setInterval(() => {
      const time = Date.now();
      set(time);
      if (time >= until) clearInterval(timer);
    }, 1000);
    return () => clearInterval(timer);
  }, [until]);
  return now < until ? (
    <small>
      {t("服务端建议等待", "伺服器建議等候", "Suggested wait")}{" "}
      {Math.ceil((until - now) / 1000)} s
    </small>
  ) : null;
}
