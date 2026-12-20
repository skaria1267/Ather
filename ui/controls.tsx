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
  resume: (s: string, run: string, files: boolean) => void;
}) {
  const [r, set] = useState<{
    uncertain?: string;
    pending?: string[];
    known?: boolean;
    run: string;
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
  const mismatch =
    !!r.uncertain ||
    r.provider !== c.provider ||
    r.model !== c.model ||
    (c.folder || "") !== r.folder;
  const canWrite =
    !mismatch &&
    !!r.known &&
    !!r.folder &&
    !r.pending?.length &&
    r.files.every((f) => f.matches) &&
    (c.mode || "auto") === "auto";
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
        <small>
          {r.model} · {r.run.slice(0, 8)} · {r.folder}
        </small>
        {!!r.pending?.length && (
          <p className="danger">
            {t(
              "以下操作的结果需要你核实，禁止自动重放",
              "下列操作的結果需要你核實，禁止自動重複",
              "Verify these operations manually. Replay blocked",
            )}{" "}
            · {r.pending.join(", ")}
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
      {canWrite && (
        <button
          className="primary"
          onClick={() => {
            const instruction = t(
              "继续未完成的文件任务。已核对的输出不要重建。仅为尚未完成的步骤申请新建文件。",
              "繼續未完成的檔案工作。不要重建已核對的輸出。僅為剩餘步驟申請新增檔案。",
              "Continue unfinished file steps. Reuse verified outputs, request new files only for missing steps.",
            );
            if (
              confirm(
                t(
                  "继续时会发送原会话历史和下列文件名。每次新建都需审批，命令、应用和联网保持关闭。",
                  "繼續時會傳送原對話記錄和下列檔名。每次新增均須確認，命令、應用與連網保持關閉。",
                  "Send existing conversation and output names. Every new file requires approval. Commands, apps and network tools remain off.",
                ) +
                  "\n" +
                  r.files.map((f) => f.path).join("\n"),
              )
            )
              resume(instruction + "\n" + JSON.stringify(r.files), r.run, true);
          }}
        >
          {t("继续文件任务", "繼續檔案工作", "Resume file steps")}
        </button>
      )}
      <button disabled={mismatch} onClick={() => resume(next, r.run, false)}>
        {t("只读继续，不重放写入", "唯讀繼續，不重複寫入", "Resume read-only")}
      </button>
      <button
        onClick={() =>
          ((!r.uncertain && !r.pending?.length) ||
            confirm(
              t(
                "已人工核实未确认操作，结束该任务？",
                "已人工核實未確認操作，結束該工作？",
                "Have you verified uncertain operations and want to end this task?",
              ),
            )) &&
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
    reasoning: {
      visible: !!m.thought?.trim(),
      hidden: !!m.hidden,
      durationMs: m.thoughtMs,
    },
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
export function trimHistory(
  c: Thread,
  messages: Message[],
  p?: Provider,
  manualPairs?: number,
) {
  const positions: number[] = [];
  const actual = messages.filter((m, i) => {
    if (m.error || (!m.text && !m.image)) return false;
    positions.push(i);
    return true;
  });
  const tokens = (m: Message) =>
    Math.ceil(m.text.length / 2) +
    (m.image ? 1800 * (1 + (m.moreImages?.length || 0)) : 8);
  const budget = Number(
    p?.extra?.modelContext?.[c.model] ?? p?.extra?.context ?? 0,
  );
  const before = actual.reduce((n, m) => n + tokens(m), 0);
  const pairs: number[] = [];
  for (let i = 0; i + 1 < actual.length; i++) {
    const a = actual[i],
      b = actual[i + 1];
    if (a.role === "user" && b.role === "assistant" && !a.pinned && !b.pinned)
      pairs.push(i);
  }
  // A branch ending inside the saved prefix must never receive a later answer.
  const saved = c.compression?.indices.every((n) => n < messages.length)
    ? c.compression
    : undefined;
  const old = new Set(saved?.indices);
  const omitted = new Set<number>();
  let remaining = before;
  const omit = (i: number) => {
    if (omitted.has(i)) return;
    omitted.add(i);
    omitted.add(i + 1);
    remaining -= tokens(actual[i]) + tokens(actual[i + 1]);
  };
  for (const i of pairs)
    if (old.has(positions[i]) && old.has(positions[i + 1])) omit(i);
  const savedCount = omitted.size;
  const effective =
    remaining +
    (savedCount && saved?.note.trim()
      ? Math.ceil(saved.note.length / 2) + 20
      : 0);
  const over = budget > 0 && effective > budget;
  if (manualPairs != null) {
    omitted.clear();
    remaining = before;
    for (const i of pairs.slice(0, manualPairs)) omit(i);
  } else if (over) {
    for (const i of pairs) {
      if (remaining <= budget * 0.83) break;
      if (i + 3 < actual.length) omit(i);
    }
  }
  const covered = [...omitted].sort((a, b) => a - b);
  const indices = covered.map((i) => positions[i]);
  const limit =
    manualPairs != null
      ? 3500
      : Math.min(3500, Math.max(0, (budget - remaining - 20) * 2));
  const excerpt = (n: number) =>
    "#" +
    (positions[n] + 1) +
    " " +
    actual[n].role +
    ": " +
    actual[n].text.trim().replace(/\s+/g, " ").slice(0, 96);
  // Carry a user-approved summary forward only when no covered pair was removed.
  const useSaved =
    !!saved &&
    !!savedCount &&
    pairs.every((i) => !old.has(positions[i]) || omitted.has(i));
  let outline = useSaved ? saved.note : "";
  let extra = "";
  for (const n of covered.slice().reverse()) {
    if (useSaved && old.has(positions[n])) continue;
    const line = excerpt(n);
    if (outline.length + extra.length + line.length + 1 > limit) break;
    extra = line + "\n" + extra;
  }
  outline = [outline, extra.trimEnd()].filter(Boolean).join("\n");
  if (!saved && manualPairs == null && over) {
    const previous = actual
      .slice()
      .reverse()
      .find(
        (m) =>
          m.role === "assistant" &&
          m.provider === p?.id &&
          m.covered?.length &&
          m.covered.every((n, i) => covered[i] === n),
      );
    if (previous?.covered?.length) {
      const delta = covered.slice(previous.covered.length).map(excerpt);
      outline = [previous.outline || "", ...delta].join("\n").slice(0, 3500);
    }
  }
  const kept = actual.filter((_, i) => !omitted.has(i));
  function build(note: string) {
    const history = kept.map((m) => ({
      role: m.role,
      text: m.text,
      image: m.image || "",
      more_images: m.moreImages || [],
    }));
    // Attach the excerpt to the latest question to preserve earlier pinned text.
    let last = history.length - 1;
    while (last >= 0 && history[last].role !== "user") last--;
    if (last >= 0 && note.trim()) {
      history[last].text =
        "[Earlier excerpts]\n" +
        note.trim() +
        "\n[Current]\n" +
        history[last].text;
    }
    return history;
  }
  return {
    indices,
    over,
    pairCount: pairs.length,
    savedCount,
    effective,
    covered,
    history: build(outline),
    build,
    cut: omitted.size,
    outline,
    before,
    remaining,
    budget,
    removed: covered.map((i) => ({
      index: positions[i] + 1,
      message: actual[i],
    })),
  };
}
export type Review = {
  manual?: {
    count: number;
    setCount: (n: number) => void;
    reset?: () => void;
  };
  plan: ReturnType<typeof trimHistory>;
  destination: string;
  provider: string;
  model: string;
  done: (note: string | null, usage?: Record<string, number>) => void;
};
export function HistoryReview({
  review,
  t,
  stop,
}: {
  review: Review;
  t: T;
  stop?: () => void;
}) {
  const { plan, done, destination, manual } = review;
  const ref = React.useRef<HTMLDialogElement>(null);
  const [note, edit] = useState(plan.outline);
  const [source, changeSource] = useState(() =>
    plan.removed
      .filter(({ message: m }) => !m.fileText && !m.image)
      .map(({ message: m }) => m.role + ": " + m.text)
      .join("\n")
      .slice(-32000),
  );
  const [job, setJob] = useState(""),
    [warning, warn] = useState("");
  const [usage, record] = useState<Record<string, number>>();
  async function summarize() {
    if (
      job ||
      !source.trim() ||
      !confirm(
        t(
          "将下方可编辑文字发送给当前模型，可能计费。正文可能包含文件引用。",
          "會將下方可編輯文字傳送給目前模型，可能收費。正文可能包含檔案引用。",
          "Send the editable text below to the current model? It can quote files and may incur charges.",
        ) +
          "\n" +
          destination,
      )
    )
      return;
    const id = crypto.randomUUID();
    setJob(id);
    warn("");
    try {
      const v = await invoke<{ text: string; usage?: Record<string, number> }>(
        "history_summary",
        { provider: review.provider, model: review.model, text: source, id },
      );
      edit(v.text);
      record(v.usage || {});
    } catch {
      warn(
        t(
          "摘要未完成，保留原摘录",
          "摘要未完成，保留原摘錄",
          "Summary unavailable. Original excerpts kept.",
        ),
      );
    } finally {
      setJob("");
    }
  }
  function cancel() {
    if (job) void invoke("stop", { id: job }).catch(() => {});
    done(null);
  }
  const estimate =
    plan.remaining + (note.trim() ? Math.ceil(note.length / 2) + 20 : 0);
  useEffect(() => {
    const el = ref.current!;
    el.showModal();
    return () => el.close();
  }, []);
  return (
    <dialog
      className="historyReview"
      ref={ref}
      aria-labelledby="reviewTitle"
      onCancel={(e) => {
        e.preventDefault();
        cancel();
      }}
    >
      <h3 id="reviewTitle">
        {manual
          ? t("压缩上下文", "壓縮上下文", "Compress context")
          : t("检查本轮上下文", "檢查本輪上下文", "Review this request")}
      </h3>
      {manual && (
        <>
          <p>
            {t(
              "仅影响本分支后续请求，原消息和草稿保留。固定的问答不参与压缩。",
              "僅影響本分支後續請求，原訊息與草稿保留。固定的問答不參與壓縮。",
              "Applies to future requests in this branch. Original messages, drafts and pinned pairs are kept.",
            )}
          </p>
          <label className="compactRange">
            {t(
              "压缩最早的问答轮数",
              "壓縮最早的問答回合數",
              "Oldest pairs to compress",
            )}
            <input
              type="number"
              min={1}
              max={plan.pairCount}
              value={manual.count}
              disabled={!!job || plan.pairCount < 2}
              onChange={(e) => {
                const n = Math.max(
                  1,
                  Math.min(
                    plan.pairCount,
                    Math.floor(Number(e.currentTarget.value)),
                  ),
                );
                if (
                  n !== manual.count &&
                  (note === plan.outline ||
                    confirm(
                      t(
                        "调整范围将重建摘录，继续？",
                        "調整範圍會重建摘錄，繼續？",
                        "Changing the range resets your edits. Continue?",
                      ),
                    ))
                )
                  manual.setCount(n);
              }}
            />{" "}
            / {plan.pairCount}
          </label>
        </>
      )}
      <p>{destination}</p>
      {manual && (
        <small>
          {t(
            "默认生成本地摘录。选择模型摘要才会发起额外请求。",
            "預設產生本機摘錄。選擇模型摘要才會發出額外請求。",
            "Local excerpts by default. Model summaries require a separate request.",
          )}
        </small>
      )}
      <p>
        {t("历史估算", "歷史估計", "Estimated history")} {plan.before} →{" "}
        {estimate} tokens{" "}
        {plan.budget > 0 && (
          <>
            · {t("预算", "預算", "Budget")} {plan.budget}
          </>
        )}
        {manual && (
          <small>
            {estimate < plan.before
              ? t("预计减少", "預計減少", "Estimated reduction") +
                " " +
                (plan.before - estimate) +
                " tokens"
              : t(
                  "当前摘要未节省用量，可继续精简。",
                  "目前摘要未減少用量，可繼續精簡。",
                  "This summary is not shorter yet. Edit to reduce tokens.",
                )}
          </small>
        )}
      </p>
      {plan.cut > 0 && (
        <>
          <details>
            <summary>
              {t(
                "本轮省略的原文和图片",
                "本輪省略的原文與圖片",
                "Omitted messages and images",
              )}{" "}
              · {plan.cut}
            </summary>
            {plan.removed.map(({ index, message: m }) => (
              <div key={index}>
                <b>
                  #{index} · {m.role} · {t("图片", "圖片", "Images")}{" "}
                  {m.image ? 1 + (m.moreImages?.length || 0) : 0}
                </b>
                <pre>{m.text}</pre>
              </div>
            ))}
          </details>
          <details hidden={!review.provider}>
            <summary>
              {t(
                "用当前模型生成摘要，可选",
                "用目前模型產生摘要，可選",
                "Summarize with current model (optional)",
              )}
            </summary>
            <p>
              {t(
                "预览并编辑待发送文字，最多保留末尾 32000 字。排除图片、附件消息和工具日志。",
                "預覽並編輯將傳送的文字，最多保留末尾 32000 字。排除圖片、附件訊息和工具記錄。",
                "Review the last 32,000 characters. Image and attachment messages and tool logs are excluded.",
              )}
            </p>
            <textarea
              disabled={!!job}
              rows={6}
              maxLength={32000}
              value={source}
              onChange={(e) => changeSource(e.target.value)}
            />
            {job ? (
              <button
                onClick={() => invoke("stop", { id: job }).catch(() => {})}
              >
                {t("停止摘要", "停止摘要", "Stop summary")}
              </button>
            ) : (
              <button disabled={!source.trim() || !!usage} onClick={summarize}>
                {t(
                  "生成摘要，可能计费",
                  "產生摘要，可能收費",
                  "Generate summary, may incur charges",
                )}
              </button>
            )}
            {warning && <p role="alert">{warning}</p>}
            {usage && (
              <small>
                {t("摘要用量", "摘要用量", "Summary usage")}{" "}
                {JSON.stringify(usage)}
              </small>
            )}
          </details>
          <label>
            {t(
              "本轮摘要，可改写或清空。原文保留在本机。",
              "本輪摘要，可改寫或清空。原文保留在本機。",
              "Edit or clear this summary. Originals stay in history.",
            )}
            <textarea
              rows={6}
              maxLength={3500}
              value={note}
              onChange={(e) => edit(e.target.value)}
            />
          </label>
        </>
      )}
      {plan.budget > 0 && estimate > plan.budget && (
        <p role="alert">
          {t(
            "仍超出历史预算。固定消息和最近对话会保留。可取消并新建分支。",
            "仍超出歷史預算。固定訊息與最近對話會保留。可取消並新增分支。",
            "Still over budget. Pinned and recent turns are retained. Cancel to start a branch.",
          )}
        </p>
      )}
      <div className="row">
        {stop && (
          <button
            className="red"
            onClick={() => {
              cancel();
              stop();
            }}
          >
            <Icon name="Square" />
            {t("停止当前任务", "停止目前工作", "Stop current task")}
          </button>
        )}
        {manual?.reset && (
          <button disabled={!!job} onClick={manual.reset}>
            {t("恢复原上下文", "恢復原上下文", "Restore context")}
          </button>
        )}
        <button autoFocus onClick={cancel}>
          {t("取消", "取消", "Cancel")}
        </button>
        <button
          className="primary"
          disabled={!!job}
          onClick={() => done(note, usage)}
        >
          {manual
            ? t("保存压缩", "儲存壓縮", "Save compression")
            : t("确认发送", "確認傳送", "Send")}
        </button>
      </div>
    </dialog>
  );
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
