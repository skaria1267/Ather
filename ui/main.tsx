import { RateDelay, HistoryReview, type Review } from "./controls";
import { LocalData } from "./data";
import { CodeCopy, DirectorySummary } from "./preview";
import {
  WorkspaceList,
  Transfer,
  Target,
  Presets,
  matches,
  Resize,
} from "./organize";
import { bill, trimHistory, diagnostics, Export, Recovery } from "./controls";
import { getCurrentWebview } from "@tauri-apps/api/webview";
import {
  ApprovalCard,
  BrowserBar,
  Trail,
  Panel,
  Usage,
  Preferences,
  assemble,
  options as taskOptions,
  Log,
} from "./work";
import React, { useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { open } from "@tauri-apps/plugin-dialog";
import { marked } from "marked";
import DOMPurify from "dompurify";
import { Welcome, Language, Icon, L } from "./base";
import {
  Provider,
  Thread,
  Message,
  Data,
  invoke,
  Channel,
  initial,
  create,
  branch,
  autoTitle,
  clean,
  errorText,
  protocols,
  uuid,
} from "./lib";
import Wizard from "./wizard";
import "./style.css";

const md = (s: string) =>
  DOMPurify.sanitize(marked.parse(s, { async: false }) as string, {
    ALLOWED_TAGS: [
      "p",
      "strong",
      "em",
      "blockquote",
      "code",
      "pre",
      "ul",
      "ol",
      "li",
      "h1",
      "h2",
      "h3",
      "h4",
      "hr",
      "table",
      "thead",
      "tbody",
      "tr",
      "td",
      "th",
      "del",
      "br",
      "a",
    ],
    ALLOWED_ATTR: [],
  });
function Answer({
  text,
  t,
  fail,
}: {
  text: string;
  t: ReturnType<typeof L>;
  fail: (e: unknown) => void;
}) {
  const html = React.useMemo(() => md(text), [text]);
  return <CodeCopy html={html} t={t} fail={fail} />;
}
type Layer =
  | "welcome"
  | "settings"
  | "transfer"
  | "model"
  | "wizard"
  | "history"
  | "folder"
  | "";
type Run = { id: string; thread: string; msg: Message };
function App() {
  const [review, setReview] = useState<Review>();
  const [settingsTab, section] = useState("providers");
  const [d, set] = useState<Data>(initial),
    [ps, providers] = useState<Provider[]>([]),
    [loaded, ready] = useState(false);
  const [layer, show] = useState<Layer>(""),
    [editProvider, editing] = useState<Provider>(),
    [rename, renaming] = useState(""),
    [menu, options] = useState(""),
    [query, find] = useState(""),
    [tab, choose] = useState(""),
    [run, running] = useState<Run>(),
    [notice, notify] = useState(""),
    [left, collapse] = useState(false),
    [right, panel] = useState(false),
    [dir, directory] = useState("");
  const [dropping, drop] = useState(false),
    [queue, queueFolders] = useState<string[]>([]);
  const [target, to] = useState<Target>(),
    [retryIndex, retry] = useState<number>(),
    [jump, goTo] = useState(-1),
    [below, moreBelow] = useState(false);
  const latest = useRef({} as { current?: Thread; lang: number });
  const input = useRef<HTMLTextAreaElement>(null),
    picture = useRef<HTMLInputElement>(null),
    timer = useRef<any>(0),
    undo = useRef<(() => void) | null>(null),
    follow = useRef(true),
    lastViewport = useRef({ width: 0, height: 0, scrollHeight: 0 }),
    list = useRef<HTMLDivElement>(null),
    saveQueue = useRef(Promise.resolve()),
    sending = useRef(false);
  const lang = d.lang,
    t = L(lang),
    c = d.threads.find((x) => x.id === d.current),
    p = ps.find(
      (x) =>
        x.id === c?.provider &&
        !x.missingKey &&
        x.models.includes(c.model) &&
        !x.extra?.disabled?.includes(c.model),
    );
  latest.current = { current: c, lang };
  const variants = d.threads.filter((x) => x.group === c?.group && !x.trash),
    index = variants.findIndex((x) => x.id === c?.id);
  const title = (x: Thread) => x.title || t("新建聊天", "新增對話", "New chat");
  const label = t("新建聊天", "新增對話", "New chat"),
    settings = t("设置", "設定", "Settings"),
    history = t("搜索会话", "搜尋對話", "Search chats"),
    connect = t("配置模型", "設定模型", "Connect a model"),
    cancel = t("取消", "取消", "Cancel"),
    stopLabel = t("停止", "停止", "Stop");
  useEffect(() => {
    if (run?.msg.ask && review?.manual) setReview(undefined);
  }, [run?.msg.ask, review]);
  function toast(s: string, revert?: () => void) {
    clearTimeout(timer.current);
    undo.current = revert || null;
    notify(s);
    timer.current = setTimeout(() => notify(""), 5000);
  }
  const fail = (e: unknown) => toast(errorText(String(e), lang));
  function update(part: Partial<Data>) {
    set((old) => ({ ...old, ...part }));
  }
  function patch(id: string, part: Partial<Thread>) {
    set((old) => ({
      ...old,
      threads: old.threads.map((x) => (x.id === id ? { ...x, ...part } : x)),
    }));
  }
  function select(id: string) {
    update({ current: id });
    show("");
    options("");
    if (innerWidth < 960) collapse(false);
    const opened = d.threads.find((x) => x.id === id);
    panel(innerWidth >= 960 && !!(opened?.panelOpen ?? opened?.folder));
    moreBelow(false);
    follow.current = true;
    setTimeout(() => input.current?.focus(), 50);
  }
  function add(x: Thread) {
    set((old) => ({ ...old, threads: [...old.threads, x], current: x.id }));
    select(x.id);
  }
  function start(
    folder?: string,
    provider = ps.find((a) => a.id === d.defaultId) || ps[0],
  ) {
    const saved = folder ? d.projects?.[folder] : undefined;
    const x = create(provider, folder);
    if (saved)
      Object.assign(x, {
        model: saved.model || x.model,
        provider: saved.provider || x.provider,
        mode: saved.mode,
        exclusions: saved.exclusions,
        preset: saved.preset,
      });
    add(x);
    if (folder) panel(window.innerWidth >= 960);
  }
  function localApps() {
    section("apps");
    show("settings");
  }
  function settingsPage() {
    section("providers");
    show("settings");
  }
  function wizard(old?: Provider) {
    editing(old);
    show("wizard");
  }
  function search(filter = "") {
    choose(filter);
    find("");
    show("history");
  }
  function setLanguage(v: number) {
    update({ lang: v });
  }
  function picker(index?: number) {
    if (run) return;
    retry(index);
    find("");
    show("model");
  }
  function switchTo(a: Provider, m: string) {
    if (!c || run) return;
    const choice = { provider: a, model: m, index: retryIndex };
    const caps = a.extra?.caps?.[m];
    if (
      (a.id !== c.provider &&
        !!(c.messages.length || c.folder || c.image || c.draftFile)) ||
      (caps?.image === "no" && c.messages.some((msg) => msg.image)) ||
      (caps?.tools === "no" && c.folder) ||
      trimHistory({ ...c, model: m }, c.messages, a).cut
    ) {
      to(choice);
      show("transfer");
      return;
    }
    applySwitch(choice);
  }
  function applySwitch(choice: Target, summary?: string) {
    if (!c || run) return;
    const { provider: a, model, index } = choice;
    const change = {
      provider: a.id,
      model,
      effort: "",
      switchNote:
        (p?.name || "") + " / " + c.model + " → " + a.name + " / " + model,
      ...(c.provider !== a.id ? { rules: "", search: "" } : {}),
    };
    show("");
    retry(undefined);
    to(undefined);
    if (summary !== undefined) {
      const x = branch(c, 0);
      add({
        ...x,
        ...change,
        folder: undefined,
        draft: summary,
        rules: "",
        search: "",
        preset: "",
        title: "",
        source: "default",
      });
      return;
    }
    if (index != null) {
      void send(
        { ...c, ...change },
        c.messages.slice(0, index),
        false,
        true,
        false,
        false,
        a,
      );
      return;
    }
    if (c.model !== model || c.provider !== a.id) {
      patch(c.id, change);
      toast(change.switchNote);
    }
  }
  function unlink(folder: string) {
    if (
      run ||
      !confirm(
        t(
          "解除此目录下所有聊天的关联并撤销读取授权？磁盘文件保留。",
          "解除此目錄下所有對話關聯及讀取授權？磁碟檔案會保留。",
          "Unlink all chats and revoke read permissions? Files will be kept.",
        ) +
          "\n" +
          folder,
      )
    )
      return;
    invoke("revoke_folder", { folder })
      .then(() =>
        set((old) => {
          const projects = { ...old.projects };
          delete projects[folder];
          return {
            ...old,
            projects,
            threads: old.threads.map((x) =>
              x.folder === folder
                ? { ...x, folder: undefined, rules: "", search: "" }
                : x,
            ),
          };
        }),
      )
      .catch(fail);
  }
  function togglePanel() {
    panel(!right);
    if (c) patch(c.id, { panelOpen: !right });
  }
  useEffect(() => {
    const a = d.appearance || {},
      style = document.documentElement.style;
    style.setProperty("--left", (a.left || 260) + "px");
    style.setProperty("--right", (a.right || 400) + "px");
    style.setProperty("--message-size", (a.size || 14) + "px");
    document.documentElement.dataset.compact = String(!!a.compact);
  }, [d.appearance]);
  useEffect(() => {
    if (jump < 0 || layer) return;
    const node = list.current?.querySelectorAll("article")[jump];
    if (node) follow.current = false;
    node?.scrollIntoView({ block: "center" });
    node?.classList.add("matched");
    setTimeout(() => node?.classList.remove("matched"), 2500);
    goTo(-1);
  }, [jump, layer, c?.id]);
  async function manualBrowser(origin: string) {
    if (!c || run || sending.current) return;
    const thread = c.id,
      id = uuid(),
      channel = new Channel<Partial<Message>>();
    let msg: Message = { role: "assistant", text: "" };
    sending.current = true;
    follow.current = true;
    running({ id, thread, msg });
    channel.onmessage = (event) => {
      msg = { ...msg, ask: event.ask === undefined ? msg.ask : event.ask };
      running((old) => (old?.id === id ? { id, thread, msg } : old));
    };
    try {
      const text = await invoke<string>("manual_browser", {
        id,
        provider: c.provider,
        model: c.model,
        origin,
        options: taskOptions(d, c),
        channel,
      });
      const label = t(
        "网页摘录，仅供参考",
        "網頁摘錄，僅供參考",
        "Web excerpt, reference only",
      );
      set((old) => ({
        ...old,
        threads: old.threads.map((x) =>
          x.id === thread
            ? {
                ...x,
                draft: [x.draft, label, text].filter(Boolean).join("\n\n"),
              }
            : x,
        ),
      }));
      toast(
        t(
          "网页文字已加入草稿，尚未发送",
          "網頁文字已加入草稿，尚未傳送",
          "Page added to draft, not sent",
        ),
      );
    } catch (e) {
      if (String(e) !== "denied") fail(e);
    } finally {
      sending.current = false;
      running((old) => (old?.id === id ? undefined : old));
    }
  }
  function stop() {
    if (run) invoke("stop", { id: run.id }).catch(fail);
  }
  useEffect(() => {
    invoke<{ state: Partial<Data>; providers: Provider[] }>("load")
      .then(({ state, providers: items }) => {
        const data = { ...initial, ...state };
        for (const x of data.threads) {
          if (x.partial) {
            x.messages = [
              ...x.messages,
              { ...x.partial, error: "interrupted", ask: null },
            ];
            delete x.partial;
          }
        }
        providers(items);
        if (!data.threads.some((x) => x.id === data.current && !x.trash)) {
          const x = create(
            items.find((a) => a.id === data.defaultId) || items[0],
          );
          data.threads = [...data.threads, x];
          data.current = x.id;
        }
        set(data);
        if (!items.length) show("welcome");
        ready(true);
      })
      .catch(fail);
  }, []);
  useEffect(() => {
    if (!loaded) return;
    document.documentElement.lang = ["zh-CN", "zh-TW", "en"][d.lang];
    document.documentElement.dataset.theme = ["auto", "light", "dark"][d.theme];
    saveQueue.current = saveQueue.current
      .then(() => invoke<void>("save", { data: d }))
      .catch(fail);
  }, [loaded, d]);
  function latestMessage() {
    follow.current = true;
    const el = list.current;
    if (el) {
      el.scrollTop = el.scrollHeight;
      rememberViewport(el);
    }
    moreBelow(false);
  }
  function rememberViewport(el: HTMLDivElement) {
    lastViewport.current = {
      width: el.clientWidth,
      height: el.clientHeight,
      scrollHeight: el.scrollHeight,
    };
  }
  function atEnd(el: HTMLDivElement) {
    // WebView2 can report fractional scroll offsets at non-integer DPI.
    return el.scrollHeight - el.clientHeight - el.scrollTop <= 2;
  }
  React.useLayoutEffect(() => {
    const el = list.current;
    if (!el) return;
    latestMessage();
    const sync = () => {
      if (follow.current) latestMessage();
      else {
        rememberViewport(el);
        follow.current = atEnd(el);
        moreBelow(!follow.current);
      }
    };
    const observer = new ResizeObserver(sync);
    observer.observe(el);
    observer.observe(el.querySelector(".column")!);
    // Chromium can report a clamped offset while a resize is still being laid out.
    // Recheck after layout without changing a reader's manual scroll position.
    let frame = 0;
    const resized = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(sync);
    };
    window.addEventListener("resize", resized);
    return () => {
      window.removeEventListener("resize", resized);
      cancelAnimationFrame(frame);
      observer.disconnect();
    };
  }, [c?.id, loaded, layer === "welcome"]);
  React.useLayoutEffect(() => {
    if (follow.current) latestMessage();
  }, [c?.messages, run?.thread === c?.id ? run : null]);
  const lastEscape = useRef(0);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (review || e.isComposing) return;
      if (e.ctrlKey) {
        const f: Record<string, () => void> = {
          n: () => start(),
          k: () => search(),
          m: () => picker(),
          b: () => collapse(!left),
          j: togglePanel,
          ".": stop,
          ",": settingsPage,
        };
        const cmd = f[e.key.toLowerCase()];
        if (cmd) {
          e.preventDefault();
          cmd();
        }
      }
      if (e.key === "Escape") {
        if (layer) show("");
        else if (menu) options("");
        else if (Date.now() - lastEscape.current < 600) stop();
        else {
          lastEscape.current = Date.now();
          if (innerWidth < 960) {
            collapse(false);
            panel(false);
          }
        }
      }
      if (e.key === "F2" && c && !layer) {
        e.preventDefault();
        renaming(c.id);
      }
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  });
  useEffect(() => {
    if (!(window as any).__TAURI_INTERNALS__?.metadata) return;
    let gone = false;
    const registration = getCurrentWebview().onDragDropEvent(async (e) => {
      if (gone || document.querySelector("dialog.historyReview[open]")) return;
      drop(e.payload.type === "enter" || e.payload.type === "over");
      if (e.payload.type !== "drop") return;
      const folders: string[] = [];
      const { current, lang } = latest.current;
      for (const path of e.payload.paths) {
        try {
          const v = await invoke<{
            folder?: string;
            image?: string;
            text?: string;
          }>("dropped", { path });
          if (v.folder) folders.push(v.folder);
          else if (current && v.image) addImage(current.id, v.image);
          else if (current && v.text)
            set((d) => ({
              ...d,
              threads: d.threads.map((a) =>
                a.id === current.id
                  ? { ...a, draftFile: true, draft: a.draft + "\n" + v.text }
                  : a,
              ),
            }));
        } catch (err) {
          toast(errorText(String(err), lang));
        }
      }
      if (folders.length) {
        directory(folders[0]);
        queueFolders(folders.slice(1));
        show("folder");
      } else {
        show("");
      }
    });
    return () => {
      gone = true;
      registration.then((fn) => fn());
    };
  }, []);
  function confirmDir(yes: boolean) {
    if (yes) start(dir);
    else show("");
    if (queue.length) {
      directory(queue[0]);
      queueFolders(queue.slice(1));
      show("folder");
    }
  }
  async function nameChat(x: Thread, first: Message, force = false) {
    if (force && !first) return;
    if (
      force &&
      x.source === "manual" &&
      !confirm(
        t(
          "替换已手动设置的标题？",
          "替換手動設定的標題？",
          "Replace your custom title?",
        ),
      )
    )
      return;
    if (
      force &&
      (!d.prefs?.naming || x.folder || first.fileText || !first.text.trim())
    ) {
      patch(x.id, {
        title: autoTitle(first.text) || t("图片", "圖片", "Image"),
        source: "auto",
      });
      return;
    }
    if (
      !d.prefs?.naming ||
      x.folder ||
      first.fileText ||
      (!force && x.source === "manual") ||
      !first.text.trim() ||
      (!force && x.messages.length !== 1)
    )
      return;
    try {
      const [provider, model] = d.prefs.namer
        ? JSON.parse(d.prefs.namer)
        : [x.provider, x.model];
      const source = ps.find(
        (a) =>
          a.id === provider &&
          !a.missingKey &&
          a.models.includes(model) &&
          !a.extra?.disabled?.includes(model),
      );
      if (!source) return;
      if (
        provider !== x.provider &&
        !confirm(
          t(
            "将首条文字发送至命名模型",
            "將首則文字傳送至命名模型",
            "Send first message text for naming to",
          ) +
            " " +
            source.base +
            " ?",
        )
      )
        return;
      const result = await invoke<{
        text: string;
        usage?: Record<string, number>;
      }>("title_request", {
        provider,
        model,
        instruction: d.prefs.titlePrompt || null,
        text: Array.from(first.text).slice(0, 500).join(""),
      });
      const name = clean(
        result.text.replace(/^[\s"‘“'「]+|[\s"’”'」。.]+$/g, ""),
        30,
      );
      if (name)
        set((d) => ({
          ...d,
          threads: d.threads.map((a) =>
            a.id === x.id &&
            (a.source !== "manual" || (force && a.title === x.title))
              ? { ...a, title: name, source: "auto", namingUsage: result.usage }
              : a,
          ),
        }));
    } catch {}
  }
  function commit(x: Thread, raw: string) {
    const s = clean(raw, 80);
    renaming("");
    if (!s || s === title(x)) return;
    patch(x.id, { title: s, source: "manual" });
    toast(t("已重命名", "已重新命名", "Renamed"), () =>
      patch(x.id, { title: x.title, source: x.source }),
    );
  }
  function editor(x: Thread) {
    return (
      <input
        autoFocus
        className="rename"
        maxLength={80}
        aria-label={t("会话名称", "對話名稱", "Chat title")}
        defaultValue={title(x)}
        onFocus={(e) => e.target.select()}
        onBlur={(e) => {
          if (!e.currentTarget.dataset.skip) commit(x, e.currentTarget.value);
        }}
        onKeyDown={(e) => {
          if (e.nativeEvent.isComposing) return;
          if (e.key === "Enter") e.currentTarget.blur();
          if (e.key === "Escape") {
            e.stopPropagation();
            e.currentTarget.dataset.skip = "true";
            renaming("");
          }
        }}
      />
    );
  }
  function compress(count?: number) {
    if (!c || review || (sending.current && !run) || run?.msg.ask) return;
    const thread = c;
    const last = thread.compression;
    const full = trimHistory(
      thread,
      thread.messages,
      p,
      Number.MAX_SAFE_INTEGER,
    );
    const reset = () => {
      setReview(undefined);
      patch(thread.id, { compression: undefined });
      toast(
        t("已恢复原上下文", "已恢復原上下文", "Original context restored"),
        () => patch(thread.id, { compression: last }),
      );
    };
    if (!full.pairCount) {
      if (last) reset();
      else
        toast(
          t(
            "需要至少一轮未固定的完整问答",
            "需要至少一輪未固定的完整問答",
            "At least one complete unpinned pair is required",
          ),
        );
      return;
    }
    const n = count ?? Math.max(1, full.pairCount - 1, full.savedCount / 2);
    const plan = trimHistory(thread, thread.messages, p, n);
    setReview({
      plan,
      manual: { count: n, setCount: compress, reset: last ? reset : undefined },
      provider: !run && p ? p.id : "",
      model: thread.model,
      destination:
        t(
          "本地保存，不发送消息",
          "本機儲存，不傳送訊息",
          "Save locally without sending a chat message",
        ) + (p ? " · " + p.name + " / " + thread.model + " · " + p.base : ""),
      done: (note, usage) => {
        setReview(undefined);
        if (note === null) return;
        patch(thread.id, {
          compression: {
            note: note.trim(),
            indices: plan.indices,
            usage: usage ?? (note === last?.note ? last?.usage : undefined),
          },
        });
        toast(
          t(
            "已压缩，下一条消息生效",
            "已壓縮，下一則訊息生效",
            "Compressed for the next request",
          ),
          () => patch(thread.id, { compression: last }),
        );
      },
    });
  }
  async function send(
    base: Thread,
    history: Message[],
    plain = false,
    asBranch = false,
    keepDraft = false,
    recovery: false | { run: string; files: boolean } = false,
    p: Provider | undefined = ps.find(
      (a) =>
        a.id === base.provider &&
        !a.missingKey &&
        !a.extra?.disabled?.includes(base.model),
    ),
  ) {
    if (sending.current || !p) return;
    if (!asBranch && !recovery && (base.folder || base.search)) {
      try {
        if (await invoke("recover", { thread: base.id, dismiss: false })) {
          list.current
            ?.querySelector(".approve")
            ?.scrollIntoView({ block: "center" });
          fail("paused");
          return;
        }
      } catch (e) {
        fail(e);
        return;
      }
      if (sending.current) return;
    }
    if (!recovery && base.rules && base.folder) {
      try {
        const rules = await invoke<{ hash: string }>("inspect", {
          folder: base.folder,
          path: "",
          mode: "rules",
        });
        if (rules.hash !== base.rules) {
          patch(base.id, { panelTab: "files" });
          panel(true);
          toast(
            t(
              "项目规则已变化，请重新查看并确认",
              "專案規則已變更，請重新檢視並確認",
              "Project rules changed. Review them again.",
            ),
          );
          return;
        }
      } catch (e) {
        fail(e);
        return;
      }
      if (sending.current) return;
    }
    if (!recovery && base.search === "browser") {
      if (!d.prefs?.browser) {
        localApps();
        return;
      }
      if (base.mode === "read") {
        fail("browser_config");
        return;
      }
      try {
        const apps = await invoke<{ Playwright?: string }>("scan_apps");
        if (!apps.Playwright) {
          fail("browser_missing");
          return;
        }
      } catch (e) {
        fail(e);
        return;
      }
      if (sending.current) return;
    }
    if (!recovery && base.search === "native" && p.protocol === "chat") {
      toast(
        t(
          "此协议请选择 SearXNG",
          "此協定請選 SearXNG",
          "Choose SearXNG for Chat Completions",
        ),
      );
      return;
    }
    if (!recovery && base.search === "searx" && !d.prefs?.endpoint) {
      settingsPage();
      return;
    }
    if (
      base.folder &&
      assemble(d, base).includes(base.folder) &&
      !confirm(
        t(
          "发送工作区完整路径至",
          "傳送工作區完整路徑至",
          "Include full workspace path for",
        ) +
          " " +
          p.base +
          " ?",
      )
    )
      return;
    const plan = trimHistory(base, history, p);
    let summaryUsage: Record<string, number> | undefined;
    if (plan.over) {
      sending.current = true;
      const note = await new Promise<string | null>((resolve) => {
        setReview({
          plan,
          provider: p.id,
          model: base.model,
          destination: p.name + " · " + base.model + " · " + p.base,
          done: (value, usage) => {
            summaryUsage = usage;
            setReview(undefined);
            resolve(value);
          },
        });
      });
      sending.current = false;
      if (note == null) return;
      plan.outline = note;
      plan.history = plan.build(note);
    }
    const caps = p.extra?.caps?.[base.model];
    if (
      ((plan.history.some((m) => m.image) && caps?.image === "no") ||
        (base.folder && caps?.tools === "no")) &&
      !confirm(
        t(
          "模型能力可能不兼容，仍然发送？",
          "模型能力可能不相容，仍傳送？",
          "Model capabilities may not match. Send anyway?",
        ),
      )
    )
      return;
    sending.current = true;
    follow.current = true;
    const thread = asBranch ? branch(base, history.length) : base;
    const first = history[0];
    const x = {
      ...thread,
      draftFile: keepDraft ? base.draftFile : false,
      draft: keepDraft ? base.draft : "",
      image: keepDraft ? base.image : "",
      moreImages: keepDraft ? base.moreImages : [],
      messages: history,
      switchNote: undefined,
      updated: Date.now(),
    };
    if ((d.auto || d.prefs?.naming) && x.source === "default" && first) {
      x.title = autoTitle(first.text) || t("图片", "圖片", "Image");
      x.source = "auto";
    }
    if (asBranch) add(x);
    else patch(x.id, x);
    const id = uuid(),
      channel = new Channel<
        Partial<Message> & {
          log?: Log;
          terminal?: { kind: string; text: string; truncated: boolean };
        }
      >(),
      startTime = Date.now();
    let msg: Message = {
      role: "assistant",
      text: "",
      model: x.model,
      switchNote: base.switchNote,
      preset: d.presets?.find((p) => p.id === base.preset)?.name,
      source: p.name,
      provider: p.id,
      protocol: p.protocol,
      cut: plan.cut,
      outline: plan.outline,
      covered: plan.covered,
      summaryUsage,
      imageInfo: plan.history
        .flatMap((m) =>
          [m.image, ...m.more_images]
            .filter(Boolean)
            .map((image) => ({ image })),
        )
        .map(
          (m) =>
            m.image.split(";")[0] +
            " " +
            Math.floor(m.image.length * 0.75) +
            " B",
        )
        .join(", "),
    };
    running({ id, thread: x.id, msg });
    let savedAt = 0;
    const partial = () => {
      savedAt = Date.now();
      patch(x.id, {
        partial: {
          ...msg,
          ask: null,
          liveOutput: undefined,
        },
      });
    };
    partial();
    let accepting = true;
    channel.onmessage = (v) => {
      if (!accepting) return;
      if (
        v.log?.kind === "artifact" &&
        base.panelOpen !== false &&
        latest.current.current?.id === x.id &&
        innerWidth >= 960
      )
        panel(true);
      if (v.terminal)
        msg = {
          ...msg,
          liveOutput: {
            ...msg.liveOutput,
            [v.terminal.kind]:
              v.terminal.text + (v.terminal.truncated ? "\n[16 KiB]" : ""),
          },
        };
      else if (v.log) msg = { ...msg, logs: [...(msg.logs || []), v.log] };
      else msg = { ...msg, ...v };
      if (v.log?.kind === "artifact" || Date.now() - savedAt > 1500) partial();
      running((old) => (old?.id === id ? { id, thread: x.id, msg } : old));
    };
    try {
      const result = await invoke<Partial<Message>>("chat", {
        id,
        provider: p.id,
        model: x.model,
        history: plan.history,
        options: {
          ...taskOptions(d, x),
          recovery: !!recovery,
          previous_run: recovery ? recovery.run : "",
          resume_files: !!recovery && recovery.files,
        },
        prompt: assemble(d, x),
        plain,
        channel,
      });
      msg = { ...msg, ...result, cost: bill(p, result.usage) };
      if (!asBranch) void nameChat(x, first);
    } catch (e) {
      const err = String(e);
      const status = err.match(/^HTTP (\d+)/);
      msg = {
        ...msg,
        error: err.startsWith("HTTP 429 ") ? "HTTP 429" : err,
        retryAt: err.startsWith("HTTP 429 ")
          ? Date.now() + Number(err.split(" ")[2]) * 1000
          : undefined,
        status: status ? Number(status[1]) : msg.status,
      };
    } finally {
      accepting = false;
      patch(x.id, {
        partial: undefined,
        messages: [
          ...history,
          {
            ...msg,
            liveOutput: undefined,
            ask: null,
            ms: Date.now() - startTime,
          },
        ],
      });
      running(undefined);
      sending.current = false;
    }
  }
  function submit() {
    if (!c || run || (!c.draft.trim() && !c.image)) return;
    if (!p) {
      wizard();
      return;
    }
    if (
      c.image &&
      !confirm(
        1 +
          (c.moreImages?.length || 0) +
          " " +
          t("张图片将发送到", "張圖片將傳送至", "image(s) will be sent to") +
          " " +
          p.name +
          " (" +
          new URL(p.base).host +
          ")?",
      )
    )
      return;
    if (
      c.draftFile &&
      !confirm(
        t(
          "草稿包含拖入的文件内容，确认发送给",
          "草稿包含拖入的檔案內容，確認傳送至",
          "Send dropped file contents in this draft to",
        ) +
          " " +
          p.base +
          " ?",
      )
    )
      return;
    send(c, [
      ...c.messages,
      {
        role: "user",
        text: c.draft,
        image: c.image,
        moreImages: c.moreImages,
        fileText: c.draftFile,
      },
    ]);
  }
  function fork(i: number, edit = false) {
    if (!c || run) return;
    const b = branch(c, edit ? i : i + 1);
    if (edit) {
      b.draft = c.messages[i].text;
      b.image = c.messages[i].image;
      b.moreImages = c.messages[i].moreImages;
      b.draftFile = c.messages[i].fileText;
    }
    add(b);
    toast(
      t(
        "已新建分支，原会话已保留",
        "已新增分支，原對話已保留",
        "New branch created. Original kept.",
      ),
    );
  }
  function addImage(id: string, url: string) {
    set((old) => ({
      ...old,
      threads: old.threads.map((a) => {
        if (a.id !== id) return a;
        const others = a.moreImages || [];
        if (a.image && others.length >= 5) {
          setTimeout(
            () =>
              toast(
                L(old.lang)(
                  "每条消息最多 6 张图片",
                  "每則訊息最多 6 張圖片",
                  "Up to six images per message",
                ),
              ),
            0,
          );
          return a;
        }
        return a.image
          ? { ...a, moreImages: [...others, url] }
          : { ...a, image: url, moreImages: [] };
      }),
    }));
  }
  function attach(file?: File) {
    if (!file || !c) return;
    if (
      !["image/jpeg", "image/png", "image/webp"].includes(file.type) ||
      file.size > 4194304
    ) {
      fail("image");
      return;
    }
    const reader = new FileReader();
    reader.onload = () => addImage(c.id, String(reader.result));
    reader.readAsDataURL(file);
  }
  async function folder() {
    try {
      const path = await open({ directory: true, multiple: false });
      if (path) {
        await invoke("dropped", { path });
        queueFolders([]);
        directory(path);
        show("folder");
      }
    } catch (e) {
      fail(e);
    }
  }
  function done(a: Provider) {
    providers((xs) => [...xs.filter((x) => x.id !== a.id), a]);
    update({ defaultId: a.id });
    if (c && !c.messages.length && !run) {
      patch(c.id, { provider: a.id, model: a.models[0] });
      select(c.id);
    } else if (!editProvider) start(undefined, a);
    else show("settings");
  }
  function hide(x: Thread) {
    if (x.search) void invoke("close_browser", { thread: x.id }).catch(fail);
    if (
      !confirm(
        t("移到回收站？", "移到資源回收筒？", "Move to trash?") +
          " " +
          title(x),
      )
    )
      return;
    patch(x.id, { trash: true });
    if (c?.id === x.id) start();
    options("");
  }
  function icon(
    name: React.ComponentProps<typeof Icon>["name"],
    hint: string,
    fn: () => void,
    disabled = false,
  ) {
    return (
      <button
        type="button"
        title={hint}
        aria-label={hint}
        onClick={fn}
        disabled={disabled}
      >
        <Icon name={name} />
      </button>
    );
  }
  function threadRow(x: Thread) {
    const sibling = d.threads.filter((a) => !a.trash && a.group === x.group);
    return (
      <div
        key={x.id}
        className={"thread " + (x.id === c?.id ? "active" : "")}
        onContextMenu={(e) => {
          e.preventDefault();
          options(x.id);
        }}
      >
        {rename === "s" + x.id ? (
          editor(x)
        ) : (
          <button
            className="item"
            onClick={() => select(x.id)}
            onDoubleClick={() => renaming("s" + x.id)}
            onKeyDown={(e) => {
              if (e.key === "F2") {
                e.stopPropagation();
                renaming("s" + x.id);
              }
            }}
          >
            <Icon name={x.folder ? "Folder" : "MessageCircle"} />
            <span>{title(x)}</span>
            {sibling.length > 1 && (
              <small>
                {sibling.indexOf(x) + 1}/{sibling.length}
              </small>
            )}
            {run?.thread === x.id && <i className="dot" />}
          </button>
        )}
        {icon("MoreHorizontal", t("更多", "更多", "More"), () =>
          options(menu === x.id ? "" : x.id),
        )}
        {menu === x.id && (
          <div className="menu">
            <button
              onClick={() => {
                options("");
                renaming("s" + x.id);
              }}
            >
              <Icon name="FilePenLine" />
              {t("重命名", "重新命名", "Rename")}
            </button>
            <button
              disabled={!x.messages.length || !!run}
              onClick={() => {
                options("");
                void nameChat(x, x.messages[0], true);
              }}
            >
              <Icon name="RefreshCw" />
              {t("自动命名", "自動命名", "Auto-title")}
            </button>
            <button
              onClick={() => {
                patch(x.id, { pin: !x.pin });
                options("");
              }}
            >
              <Icon name="Pin" />
              {x.pin
                ? t("取消置顶", "取消置頂", "Unpin")
                : t("置顶", "置頂", "Pin")}
            </button>
            <button
              disabled={run?.thread === x.id}
              onClick={() => {
                if (x.search)
                  void invoke("close_browser", { thread: x.id }).catch(fail);
                patch(x.id, { archive: true });
                options("");
                if (c?.id === x.id) start();
              }}
            >
              <Icon name="Archive" />
              {t("归档", "封存", "Archive")}
            </button>
            <button
              disabled={run?.thread === x.id}
              className="danger"
              onClick={() => hide(x)}
            >
              <Icon name="Trash2" />
              {t("删除", "刪除", "Delete")}
            </button>
          </div>
        )}
      </div>
    );
  }
  if (!loaded || !c) return <div className="welcome">{notice || "Aether"}</div>;
  const threads = d.threads
    .filter((x) => !x.trash && !x.archive)
    .sort((a, b) => b.updated - a.updated);
  const currentRun = run?.thread === c.id;
  const messages = currentRun ? [...c.messages, run!.msg] : c.messages;
  const chooseModel = t("选择模型", "選擇模型", "Select model"),
    regenerate = t("重新生成", "重新產生", "Regenerate"),
    newBranch = t("从这里新建分支", "從這裡新增分支", "Branch from here");
  const browserName =
    d.prefs?.browser === "msedge"
      ? "Edge"
      : d.prefs?.browser === "chrome"
        ? "Chrome"
        : "";
  const language = <Language lang={lang} change={setLanguage} />;
  const close = () => {
    show(ps.length ? "" : "welcome");
    options("");
  };
  const hasPanel = layer && layer !== "welcome";
  return (
    <>
      {review && (
        <HistoryReview
          stop={run ? stop : undefined}
          key={review.manual?.count ?? "send"}
          review={review}
          t={t}
        />
      )}
      {layer === "welcome" ? (
        <>
          <div className="langtop">{language}</div>
          <Welcome
            lang={lang}
            setup={() => wizard()}
            folder={folder}
            enter={() => show("")}
          />
        </>
      ) : (
        <div
          className={
            "shell " + (left ? "toggle " : "") + (right ? "withPanel" : "")
          }
        >
          {left && (
            <button
              className="scrim"
              onClick={() => collapse(false)}
              aria-label={cancel}
            />
          )}
          <aside>
            <div className="brand">
              <i>
                <Icon name="logo" size={22} />
              </i>
              <span>Aether</span>
              <div className="grow" />
              {icon(
                "PanelLeft",
                t("折叠导航", "摺疊導覽", "Toggle sidebar"),
                () => collapse(!left),
              )}
            </div>
            <div className="row top">
              <button className="primary" onClick={() => start()} title={label}>
                <Icon name="Plus" />
                <span>{label}</span>
              </button>
              {icon("Search", history, () => search())}
            </div>
            <nav>
              {[true, false].map((pin) => {
                const group = threads.filter(
                  (x) => !!x.pin === pin && (pin || !x.folder),
                );
                return group.length ? (
                  <React.Fragment key={String(pin)}>
                    <h3>
                      {pin
                        ? t("置顶", "置頂", "Pinned")
                        : t("最近使用", "最近使用", "Recent")}
                    </h3>
                    {group.map(threadRow)}
                  </React.Fragment>
                ) : null;
              })}
              <WorkspaceList
                d={d}
                threads={threads}
                row={threadRow}
                start={start}
                update={update}
                unlink={unlink}
                busy={!!run}
                t={t}
              />
            </nav>
            <div className="foot">
              <button
                onClick={folder}
                title={t("打开文件夹", "開啟資料夾", "Open folder")}
              >
                <Icon name="FolderOpen" />
                <span>{t("打开文件夹", "開啟資料夾", "Open folder")}</span>
              </button>
              <button
                onClick={() => search("archive")}
                title={t(
                  "归档与回收站",
                  "封存與資源回收筒",
                  "Archive and trash",
                )}
              >
                <Icon name="Archive" />
                <span>
                  {t("归档与回收站", "封存與資源回收筒", "Archive and trash")}
                </span>
              </button>
              {language}
              <button onClick={settingsPage} title={settings}>
                <Icon name="Settings2" />
                <span>{settings}</span>
              </button>
            </div>
          </aside>
          {!left && <Resize side="left" d={d} update={update} t={t} />}
          <main>
            <header>
              <div className="hamb">
                {icon("Menu", t("导航", "導覽", "Navigation"), () =>
                  collapse(!left),
                )}
              </div>
              {rename === c.id ? (
                editor(c)
              ) : (
                <button
                  className="title"
                  onClick={() => renaming(c.id)}
                  title={t("重命名会话", "重新命名對話", "Rename chat")}
                >
                  {title(c)}
                </button>
              )}
              {variants.length > 1 && (
                <div className="row branches">
                  {icon(
                    "ChevronLeft",
                    t("上个分支", "上個分支", "Previous branch"),
                    () => select(variants[index - 1].id),
                    index < 1,
                  )}
                  {index + 1}/{variants.length}
                  {icon(
                    "ChevronRight",
                    t("下个分支", "下個分支", "Next branch"),
                    () => select(variants[index + 1].id),
                    index === variants.length - 1,
                  )}
                </div>
              )}
              <div className="grow" />
              {!!d.presets?.length && (
                <select
                  className="presetPick"
                  disabled={!!run}
                  aria-label={t("预设", "預設", "Preset")}
                  value={c.preset || ""}
                  onChange={(e) => patch(c.id, { preset: e.target.value })}
                >
                  <option value="">
                    {t("默认预设", "預設值", "Default preset")}
                  </option>
                  {d.presets.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.name}
                    </option>
                  ))}
                </select>
              )}
              {run ? (
                <>
                  <button className="status" onClick={() => select(run.thread)}>
                    <i className="dot" />
                    {run.msg.ask
                      ? t("等待授权", "等候授權", "Approval needed")
                      : t("运行中", "執行中", "Running")}{" "}
                    {run.msg.logs?.at(-1)?.round}
                  </button>
                  <button className="red" onClick={stop}>
                    <Icon name="Square" />
                    {stopLabel}
                  </button>
                </>
              ) : (
                <button
                  className="pick"
                  onClick={() => (ps.length ? picker() : wizard())}
                >
                  <span>{p ? p.name + " / " + c.model : chooseModel}</span>
                  <Icon name="ChevronDown" />
                </button>
              )}
              {icon(
                "PanelRight",
                t("会话详情", "對話詳細資訊", "Chat details"),
                togglePanel,
              )}
            </header>
            <div className="feed">
              <div
                className="messages"
                role="region"
                aria-label={t("聊天记录", "聊天記錄", "Chat history")}
                tabIndex={0}
                onWheelCapture={(e) => {
                  if (e.deltaY < 0) follow.current = false;
                }}
                onClickCapture={(e) => {
                  if ((e.target as Element).closest("summary"))
                    follow.current = false;
                }}
                onKeyDown={(e) => {
                  if (e.target !== e.currentTarget) return;
                  if (e.key === "End") {
                    e.preventDefault();
                    latestMessage();
                  } else if (["ArrowUp", "PageUp", "Home"].includes(e.key))
                    follow.current = false;
                }}
                ref={list}
                aria-busy={currentRun}
                onScroll={(e) => {
                  const el = e.currentTarget;
                  const prev = lastViewport.current;
                  if (
                    follow.current &&
                    (el.clientWidth !== prev.width ||
                      el.clientHeight !== prev.height ||
                      el.scrollHeight !== prev.scrollHeight)
                  ) {
                    latestMessage();
                    return;
                  }
                  rememberViewport(el);
                  follow.current = atEnd(el);
                  moreBelow(!follow.current);
                }}
              >
                {!messages.length && (
                  <div className="empty">
                    <Icon name="logo" size={34} />
                    <h2>
                      {t(
                        "有什么可以帮你？",
                        "有什麼可以幫你？",
                        "How can I help?",
                      )}
                    </h2>
                    {c.folder && <small>{c.folder}</small>}
                    {!p && (
                      <button className="link" onClick={() => wizard()}>
                        {connect}
                      </button>
                    )}
                  </div>
                )}
                <div className="column">
                  <Recovery
                    key={c.id}
                    c={c}
                    busy={!!run}
                    fail={fail}
                    t={t}
                    resume={(text, run, files) =>
                      send(
                        c,
                        [...c.messages, { role: "user", text }],
                        false,
                        false,
                        true,
                        { run, files },
                      )
                    }
                  />
                  {messages.map((m, i) => {
                    const user = m.role === "user",
                      live = currentRun && i === messages.length - 1;
                    return (
                      <article
                        key={c.id + "-" + i}
                        className={user ? "user" : "assistant"}
                      >
                        {m.switchNote && (
                          <div className="switchNote">{m.switchNote}</div>
                        )}
                        {m.moreImages?.length ? (
                          <div className="gallery">
                            {[m.image, ...m.moreImages].map((src, j) => (
                              <img key={j} src={src} alt={String(j + 1)} />
                            ))}
                          </div>
                        ) : (
                          m.image && (
                            <img
                              src={m.image}
                              alt={t("附件", "附件", "Attachment")}
                            />
                          )
                        )}
                        {(m.thought?.trim() ||
                          m.hidden ||
                          (m.usage?.reasoning_tokens ?? 0) > 0) && (
                          <details
                            className="reasoning"
                            open={
                              d.appearance?.thinking === "open" || undefined
                            }
                          >
                            <summary>
                              <Icon name="Lightbulb" />
                              {!m.thought?.trim()
                                ? t(
                                    "服务端未提供可读的思考内容",
                                    "服務端未提供可讀的思考內容",
                                    "No readable reasoning returned",
                                  )
                                : t(
                                    "服务端返回的思考内容",
                                    "服務端提供的思考內容",
                                    "Provider reasoning or summary",
                                  )}{" "}
                              {live &&
                                !m.text &&
                                d.appearance?.thinking !== "hidden" && (
                                  <small className="peek">
                                    {m.thought
                                      ?.trim()
                                      .split("\n")
                                      .pop()
                                      ?.slice(-90)}
                                  </small>
                                )}
                              {m.thoughtMs != null
                                ? Math.round(m.thoughtMs / 100) / 10 + " s"
                                : ""}{" "}
                              {m.usage?.reasoning_tokens != null
                                ? m.usage.reasoning_tokens + " tokens"
                                : ""}
                            </summary>
                            {m.thought && (
                              <button
                                onClick={() =>
                                  navigator.clipboard
                                    .writeText(m.thought!)
                                    .catch(fail)
                                }
                              >
                                <Icon name="Copy" />
                                {t(
                                  "复制思考内容",
                                  "複製思考內容",
                                  "Copy reasoning",
                                )}
                              </button>
                            )}
                            <pre>
                              {m.thought ||
                                (!m.hidden &&
                                  t(
                                    "仅返回了推理用量，未返回文字或摘要。",
                                    "僅傳回推理用量，未傳回文字或摘要。",
                                    "Only the token count was returned, with no text or summary.",
                                  ))}
                              {m.hidden
                                ? t(
                                    "部分内容已隐藏",
                                    "部分內容已隱藏",
                                    "Some content is hidden",
                                  )
                                : ""}
                            </pre>
                          </details>
                        )}
                        {!!m.cut && (
                          <details>
                            <summary>
                              {t(
                                "上下文摘录",
                                "上下文摘錄",
                                "Context excerpts",
                              )}{" "}
                              · {m.cut}
                            </summary>
                            <pre>{m.outline}</pre>
                            {m.summaryUsage && (
                              <small>
                                {t("摘要用量", "摘要用量", "Summary usage")}{" "}
                                {JSON.stringify(m.summaryUsage)}
                              </small>
                            )}
                          </details>
                        )}
                        {user ? (
                          <div className="bubble">{m.text}</div>
                        ) : (
                          <Answer text={m.text} t={t} fail={fail} />
                        )}
                        {!!m.logs?.length && (
                          <Trail logs={m.logs} lang={lang} fail={fail} />
                        )}
                        {live && m.liveOutput && (
                          <details className="jobcard" open>
                            <summary>
                              PowerShell ·{" "}
                              {t("实时输出", "即時輸出", "Live output")}
                            </summary>
                            <pre>{m.liveOutput.stdout}</pre>
                            {m.liveOutput.stderr && (
                              <pre className="danger">
                                {m.liveOutput.stderr}
                              </pre>
                            )}
                          </details>
                        )}
                        {live &&
                          m.ask &&
                          (m.ask.action !== "takeover" ||
                            !browserName ||
                            !c.search) && (
                            <ApprovalCard
                              key={m.ask.ticket}
                              ask={m.ask}
                              t={t}
                              fail={fail}
                            />
                          )}
                        {live && !m.text && !m.ask && (
                          <span className="busy">
                            {t(
                              "等待回复…",
                              "等候回覆…",
                              "Waiting for a reply…",
                            )}
                          </span>
                        )}
                        {m.error && (
                          <div className="diagnostic" role="alert">
                            <Icon name="AlertTriangle" />
                            {errorText(m.error, lang)}
                            {m.retryAt && <RateDelay until={m.retryAt} t={t} />}
                            {m.error === "empty" && m.thought && (
                              <small>
                                {t(
                                  "只收到思考内容，未收到正文",
                                  "只收到思考內容，未收到正文",
                                  "Reasoning only, without message text",
                                )}
                              </small>
                            )}
                            {m.status === 401 && (
                              <button onClick={settingsPage}>{settings}</button>
                            )}
                            {/^(web_|browser_|browser$)/.test(m.error) && (
                              <button onClick={localApps}>
                                {t(
                                  "浏览器设置",
                                  "瀏覽器設定",
                                  "Browser settings",
                                )}
                              </button>
                            )}
                            {m.error !== "uncertain" &&
                              !/^(web_|browser_|browser$)/.test(m.error) && (
                                <button
                                  disabled={!!run}
                                  onClick={() => picker(i)}
                                >
                                  {t(
                                    "换模型重试",
                                    "換模型重試",
                                    "Retry with another model",
                                  )}
                                </button>
                              )}
                            <small>
                              {m.events ?? 0} {t("个事件", "個事件", "events")}
                            </small>
                            {!/^(web_|browser_|browser$)/.test(m.error) && (
                              <button
                                disabled={
                                  !!run || !p || m.error === "uncertain"
                                }
                                onClick={() =>
                                  send(c, c.messages.slice(0, i), true, true)
                                }
                              >
                                {t(
                                  "非流式重试",
                                  "非串流重試",
                                  "Retry without stream",
                                )}
                              </button>
                            )}
                          </div>
                        )}
                        {!user && !live && (
                          <details className="diagline">
                            <summary>
                              {t(
                                "诊断与用量",
                                "診斷與用量",
                                "Diagnostics and usage",
                              )}{" "}
                              {m.cost != null ? " · $" + m.cost.toFixed(6) : ""}
                            </summary>
                            {!m.thought?.trim() &&
                              !m.hidden &&
                              !m.usage?.reasoning_tokens && (
                                <p>
                                  {m.protocol === "claude"
                                    ? t(
                                        "未收到可读的思考内容。若模型支持，可在输入区选择自适应摘要后发送新消息。",
                                        "未收到可讀的思考內容。若模型支援，可在輸入區選擇自適應摘要後傳送新訊息。",
                                        "No readable reasoning. If supported, select Adaptive summary and send a new message.",
                                      )
                                    : t(
                                        "这条回复没有收到可展示的思考内容。可检查输入区的思考设置和中转支持情况。",
                                        "這則回覆沒有收到可顯示的思考內容。可檢查輸入區的思考設定與中轉支援情況。",
                                        "No visible reasoning received. Check the reasoning setting and provider support.",
                                      )}
                                </p>
                              )}
                            <Export
                              data={diagnostics(m)}
                              name="Aether-diagnostics"
                              fail={fail}
                              t={t}
                            />
                          </details>
                        )}
                        {!live && (
                          <div className="actions">
                            {!user && (
                              <small>
                                {m.model} · {m.source} · {m.ms} ms {m.preset}
                              </small>
                            )}
                            {icon("Copy", t("复制", "複製", "Copy"), () =>
                              navigator.clipboard
                                .writeText(m.text)
                                .then(() =>
                                  toast(t("已复制", "已複製", "Copied")),
                                )
                                .catch(fail),
                            )}
                            {icon(
                              "Pin",
                              m.pinned
                                ? t(
                                    "取消固定上下文",
                                    "取消固定上下文",
                                    "Unpin context",
                                  )
                                : t("固定上下文", "固定上下文", "Pin context"),
                              () =>
                                patch(c.id, {
                                  messages: c.messages.map((v, n) =>
                                    n === i ? { ...v, pinned: !m.pinned } : v,
                                  ),
                                }),
                              !!run,
                            )}
                            {m.pinned && (
                              <small>{t("已固定", "已固定", "Pinned")}</small>
                            )}
                            {!user &&
                              icon(
                                "ChevronDown",
                                t(
                                  "用其他模型重新生成",
                                  "使用其他模型重新產生",
                                  "Regenerate with another model",
                                ),
                                () => picker(i),
                                !!run,
                              )}
                            {user && i === c.messages.length - 1 && (
                              <button
                                disabled={!!run || !p}
                                onClick={() =>
                                  send(c, c.messages, false, false, true)
                                }
                              >
                                <Icon name="RefreshCw" size={14} />
                                {t("生成回复", "產生回覆", "Generate reply")}
                              </button>
                            )}
                            {user
                              ? icon(
                                  "FilePenLine",
                                  t(
                                    "编辑并分支",
                                    "編輯並分支",
                                    "Edit in branch",
                                  ),
                                  () => fork(i, true),
                                  !!run,
                                )
                              : icon(
                                  "RefreshCw",
                                  regenerate,
                                  () =>
                                    send(
                                      c,
                                      c.messages.slice(0, i),
                                      false,
                                      true,
                                    ),
                                  !!run || !p,
                                )}
                            <button
                              disabled={!!run}
                              onClick={() => fork(i)}
                              title={newBranch}
                            >
                              <Icon name="Plus" size={14} />
                              {newBranch}
                            </button>
                          </div>
                        )}
                      </article>
                    );
                  })}
                </div>
              </div>
              {below && (
                <button className="jump" onClick={latestMessage}>
                  {t("回到底部", "回到底部", "Jump to latest")}
                </button>
              )}
            </div>
            <section className="compose">
              {browserName && c.search && c.mode !== "read" && (
                <BrowserBar
                  key={c.id}
                  thread={c.id}
                  name={browserName}
                  busy={!!run}
                  ask={currentRun ? run?.msg.ask : null}
                  manual={manualBrowser}
                  t={t}
                  fail={fail}
                />
              )}
              <div className="entry">
                {c.image && (
                  <div className="row">
                    <div className="gallery">
                      {[c.image, ...(c.moreImages || [])].map((src, j, all) => (
                        <div className="row" key={j}>
                          <img src={src} alt={String(j + 1)} />
                          {icon("X", cancel, () => {
                            const next = all.filter((_, i) => i !== j);
                            patch(c.id, {
                              image: next[0] || "",
                              moreImages: next.slice(1),
                            });
                          })}
                        </div>
                      ))}
                    </div>
                  </div>
                )}
                <textarea
                  ref={input}
                  value={c.draft}
                  placeholder={t(
                    "输入消息，Shift+Enter 换行",
                    "輸入訊息，Shift+Enter 換行",
                    "Message Aether, Shift+Enter for a new line",
                  )}
                  onChange={(e) => {
                    patch(c.id, { draft: e.target.value });
                    if (c.folder && e.target.value.endsWith("@")) {
                      patch(c.id, { panelTab: "files" });
                      panel(true);
                    }
                  }}
                  onPaste={(e) => {
                    if (e.clipboardData.files.length) {
                      e.preventDefault();
                      Array.from(e.clipboardData.files).forEach(attach);
                    }
                  }}
                  onKeyDown={(e) => {
                    if (e.nativeEvent.isComposing) return;
                    if (e.key === "Enter" && !e.shiftKey) {
                      e.preventDefault();
                      submit();
                    }
                    if (e.key === "ArrowUp" && !c.draft) {
                      let n = c.messages.map((m) => m.role).lastIndexOf("user");
                      if (n >= 0) fork(n, true);
                    }
                  }}
                />
                <div className="row">
                  <input
                    hidden
                    type="file"
                    multiple
                    ref={picture}
                    accept="image/png,image/jpeg,image/webp"
                    onChange={(e) => {
                      Array.from(e.target.files || []).forEach(attach);
                      e.target.value = "";
                    }}
                  />
                  {icon(
                    "Paperclip",
                    t("添加图片", "新增圖片", "Add image"),
                    () => picture.current?.click(),
                  )}
                  <select
                    className="web-choice"
                    aria-label={t("联网", "連網", "Web")}
                    disabled={!!run}
                    value={c.search || ""}
                    onChange={(e) => {
                      const search = e.target.value;
                      if (search === "browser" && !browserName) {
                        localApps();
                        return;
                      }
                      if (
                        !search ||
                        confirm(
                          t(
                            "允许本会话联网检索，可能计费。服务为",
                            "允許此對話連網搜尋，可能計費。服務為",
                            "Allow web access for this chat. Charges may apply. Service",
                          ) +
                            " " +
                            (search === "browser"
                              ? browserName +
                                t(
                                  " 独立窗口，每次打开与回传网页文字均需确认",
                                  " 獨立視窗，每次開啟與回傳網頁文字均需確認",
                                  " in a dedicated window. Opening a page and returning its text require approval",
                                )
                              : search === "native"
                                ? p?.base
                                : d.prefs?.endpoint || "SearXNG") +
                            " ?",
                        )
                      ) {
                        if (!search)
                          void invoke("close_browser", { thread: c.id }).catch(
                            fail,
                          );
                        patch(c.id, { search });
                      }
                    }}
                  >
                    <option value="">{t("联网关", "連網關", "Web off")}</option>
                    <option value="native" disabled={p?.protocol === "chat"}>
                      {t("原生搜索", "原生搜尋", "Native web")}
                    </option>
                    <option value="searx">SearXNG</option>
                    <option value="browser">
                      {browserName
                        ? t("仅用 ", "僅用 ", "Only ") + browserName
                        : t("配置浏览器", "設定瀏覽器", "Set up browser")}
                    </option>
                  </select>
                  {p && p.extra?.caps?.[c.model]?.thinking !== "no" && (
                    <select
                      className="web-choice"
                      disabled={!!run}
                      value={c.effort || ""}
                      title={
                        p.protocol === "claude"
                          ? t(
                              "跟随接口不会主动请求摘要。支持的模型可选自适应摘要，可能增加费用。",
                              "跟隨介面不會主動要求摘要。支援的模型可選自適應摘要，可能增加費用。",
                              "Provider default does not request a summary. Adaptive summary requires model support and may cost more.",
                            )
                          : t(
                              "自动沿用供应商设置。手动开启可能增加费用，需模型支持。",
                              "自動沿用供應商設定。手動開啟可能增加費用，需模型支援。",
                              "Auto uses provider settings. Explicit reasoning needs model support and may cost more.",
                            )
                      }
                      aria-label={t("思考强度", "思考強度", "Reasoning effort")}
                      onChange={(e) => patch(c.id, { effort: e.target.value })}
                    >
                      <option value="">
                        {p.protocol === "claude"
                          ? t(
                              "思考跟随接口",
                              "思考跟隨介面",
                              "Provider default",
                            )
                          : t("思考自动", "思考自動", "Auto reasoning")}
                      </option>
                      {p.protocol === "claude" && (
                        <option value="adaptive">
                          {t("自适应摘要", "自適應摘要", "Adaptive summary")}
                        </option>
                      )}
                      <option value="off">
                        {t("思考关", "思考關", "Off")}
                      </option>
                      <option value="low">{t("低", "低", "Low")}</option>
                      <option value="medium">{t("中", "中", "Medium")}</option>
                      <option value="high">{t("高", "高", "High")}</option>
                    </select>
                  )}
                  {c.folder && (
                    <select
                      className="web-choice"
                      disabled={!!run}
                      aria-label={t("权限", "權限", "Permissions")}
                      value={c.mode || "auto"}
                      onChange={(e) => {
                        if (e.target.value === "read" && c.search)
                          void invoke("close_browser", { thread: c.id }).catch(
                            fail,
                          );
                        patch(c.id, { mode: e.target.value });
                      }}
                    >
                      <option value="auto">
                        {t("工作区自动", "工作區自動", "Auto")}
                      </option>
                      <option value="read">
                        {t("只读", "唯讀", "Read only")}
                      </option>
                    </select>
                  )}
                  <button
                    className="quiet"
                    onClick={() => {
                      section("prompts");
                      show("settings");
                    }}
                  >
                    <Icon name="Settings2" />
                    {t("提示词", "提示詞", "Prompt")}
                  </button>
                  <button
                    className="quiet compactButton"
                    data-active={!!c.compression}
                    onClick={() => compress()}
                    disabled={!!run?.msg.ask}
                    title={
                      run
                        ? t(
                            "只调整后续请求，当前请求保持不变",
                            "僅調整後續請求，目前請求保持不變",
                            "Applies to future requests only",
                          )
                        : t(
                            "选择旧问答，预览并保存摘要",
                            "選擇舊問答，預覽並儲存摘要",
                            "Review and save a summary of earlier turns",
                          )
                    }
                    aria-label={t(
                      "压缩上下文",
                      "壓縮上下文",
                      "Compress context",
                    )}
                  >
                    <Icon name="Minimize2" />
                    {t("压缩上下文", "壓縮上下文", "Compress context")}
                    {c.compression && (
                      <span>
                        {c.compression.indices.length / 2}{" "}
                        {t("轮", "輪", "pairs")}
                      </span>
                    )}
                  </button>
                  <div className="grow" />
                  {run ? (
                    <button className="red" onClick={stop}>
                      <Icon name="Square" />
                      {stopLabel}
                    </button>
                  ) : (
                    <button
                      className="primary"
                      onClick={() => (p ? submit() : wizard())}
                      disabled={!!p && !(c.draft.trim() || c.image)}
                    >
                      <Icon name={p ? "ArrowUp" : "Plug"} />
                      {p ? t("发送", "傳送", "Send") : connect}
                    </button>
                  )}
                </div>
              </div>
            </section>
          </main>
          {right && <Resize side="right" d={d} update={update} t={t} />}
          {right && (
            <section className="panel">
              <h2>
                {t("会话详情", "對話詳細資訊", "Chat details")}
                {icon("X", cancel, togglePanel)}
              </h2>
              <div className="panelTabs">
                {Object.entries({
                  files: t("文件", "檔案", "Files"),
                  tasks: t("任务", "工作", "Tasks"),
                  changes: t("变更", "變更", "Changes"),
                  usage: t("用量", "用量", "Usage"),
                  branches: t("分支", "分支", "Branches"),
                }).map(([key, name]) => (
                  <button
                    aria-pressed={(c.panelTab || "files") === key}
                    key={key}
                    onClick={() => patch(c.id, { panelTab: key })}
                  >
                    {name}
                  </button>
                ))}
              </div>
              {(!c.panelTab || c.panelTab === "files") && (
                <>
                  <p>{title(c)}</p>
                  <small>{c.folder}</small>
                  {!c.folder && (
                    <button
                      disabled={!!run}
                      onClick={async () => {
                        try {
                          const dir = await invoke<string>("private_folder", {
                            thread: c.id,
                          });
                          patch(c.id, {
                            folder: dir,
                            mode: "auto",
                            rules: "",
                            owned: true,
                          });
                        } catch (e) {
                          fail(e);
                        }
                      }}
                    >
                      <Icon name="Folder" />
                      {t(
                        "为本会话创建独立成果目录",
                        "為此對話建立獨立成果目錄",
                        "Create private output folder for this chat",
                      )}
                    </button>
                  )}
                  {c.folder && (
                    <button
                      disabled={!!run}
                      onClick={() =>
                        confirm(
                          t(
                            "只解除关联，磁盘文件会保留。继续？",
                            "只解除關聯，磁碟檔案會保留。繼續？",
                            "Unlink folder? Files will stay on disk.",
                          ),
                        ) && patch(c.id, { folder: "", rules: "" })
                      }
                    >
                      {t("移除关联", "移除關聯", "Unlink folder")}
                    </button>
                  )}
                  {c.folder && (
                    <div className="row wrap">
                      <button disabled={!!run} onClick={() => start(c.folder)}>
                        <Icon name="Plus" />
                        {label}
                      </button>
                      <button
                        disabled={!!run || !p}
                        onClick={() => {
                          const folder = c.folder!;
                          update({
                            projects: {
                              ...d.projects,
                              [folder]: {
                                ...d.projects?.[folder],
                                model: c.model,
                                provider: c.provider,
                                preset: c.preset,
                                mode: c.mode,
                                exclusions: c.exclusions,
                              },
                            },
                          });
                          toast(
                            t(
                              "已保存工作区默认设置",
                              "已儲存工作區預設設定",
                              "Workspace defaults saved",
                            ),
                          );
                        }}
                      >
                        {t(
                          "保存模型、预设和模式为项目默认",
                          "儲存模型、預設和模式為專案預設值",
                          "Save model, preset and mode as defaults",
                        )}
                      </button>
                    </div>
                  )}
                </>
              )}
              <Panel
                c={c}
                key={c.id + c.folder}
                busy={currentRun}
                lang={lang}
                fail={fail}
                patch={(v) => patch(c.id, v)}
              />
              {c.panelTab === "branches" && (
                <>
                  <h3>{t("分支", "分支", "Branches")}</h3>
                  {variants.map((x, i) => (
                    <button
                      key={x.id}
                      className={
                        "row option " + (x.id === c.id ? "selected" : "")
                      }
                      onClick={() => select(x.id)}
                    >
                      {i + 1}. {title(x)}
                    </button>
                  ))}
                </>
              )}
              {c.panelTab === "usage" && (
                <>
                  <Usage c={c} t={t} />{" "}
                  <h3>
                    {t("最近一轮用量", "最近一輪用量", "Last request usage")}
                  </h3>
                  <pre>
                    {JSON.stringify(
                      c.messages.filter((x) => x.role === "assistant").at(-1)
                        ?.usage,
                      null,
                      2,
                    )?.replace(/^null$/, t("未知", "未知", "Unknown")) ||
                      t("未知", "未知", "Unknown")}
                  </pre>
                </>
              )}
            </section>
          )}
        </div>
      )}
      {hasPanel && (
        <div
          className="overlay"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) show("");
          }}
        >
          {layer === "wizard" ? (
            <Wizard
              lang={lang}
              current={editProvider}
              complete={done}
              close={close}
            />
          ) : (
            <section
              role="dialog"
              className={
                "modal" + (layer === "settings" ? " settingsFrame" : "")
              }
            >
              <h2>
                {layer === "settings"
                  ? settings
                  : layer === "model" || layer === "transfer"
                    ? chooseModel
                    : layer === "folder"
                      ? t("关联文件夹", "關聯資料夾", "Link folder")
                      : history}
                {icon("X", cancel, () => show(""))}
              </h2>
              {layer === "transfer" && target && (
                <Transfer
                  target={target}
                  c={c}
                  t={t}
                  cancel={() => show("model")}
                  apply={(summary) => applySwitch(target, summary)}
                />
              )}
              {layer === "folder" && (
                <>
                  <p>{dir}</p>
                  <DirectorySummary key={dir} folder={dir} t={t} />
                  <small>
                    {t(
                      "仅索引名称和大小。模型可列出文件，发送内容前会另行确认。自动模式可在 outputs 新建文件。",
                      "僅索引名稱和大小。模型可列出檔案，傳送內容前會再確認。自動模式可在 outputs 新增檔案。",
                      "The model may list names and sizes. Sending content requires approval. Auto mode can create new files in outputs.",
                    )}
                  </small>
                  <button onClick={() => confirmDir(false)}>{cancel}</button>
                  <button
                    disabled={!!run}
                    onClick={() => {
                      patch(c.id, {
                        folder: dir,
                        rules: "",
                        mode: "read",
                        owned: false,
                        exclusions: d.projects?.[dir]?.exclusions || "",
                      });
                      confirmDir(false);
                      panel(true);
                    }}
                  >
                    {t(
                      "关联当前聊天，只读",
                      "關聯目前對話，唯讀",
                      "Link to current chat read-only",
                    )}
                  </button>
                  <button className="primary" onClick={() => confirmDir(true)}>
                    {label}
                  </button>
                </>
              )}
              {layer === "settings" && (
                <>
                  <div className="settingsNav">
                    {Object.entries({
                      providers: t("供应商与模型", "供應商與模型", "Providers"),
                      prompts: t("提示词", "提示詞", "Prompts"),
                      naming: t("会话命名", "對話命名", "Naming"),
                      web: t("联网与预算", "連網與預算", "Web and limits"),
                      apps: t("本地应用", "本機應用", "Local apps"),
                      display: t("语言与外观", "語言與外觀", "Appearance"),
                      data: t("数据与关于", "資料與關於", "Data and about"),
                    }).map(([key, name]) => (
                      <button
                        key={key}
                        aria-pressed={settingsTab === key}
                        onClick={() => section(key)}
                      >
                        {name}
                      </button>
                    ))}
                  </div>
                  <div className="settingsBody" key={settingsTab}>
                    {settingsTab === "display" && (
                      <div className="row">
                        {language}
                        <div className="grow" />
                        <select
                          aria-label={t("主题", "主題", "Theme")}
                          value={d.theme}
                          onChange={(e) => update({ theme: +e.target.value })}
                        >
                          {[
                            t("跟随系统", "跟隨系統", "System"),
                            t("浅色", "淺色", "Light"),
                            t("深色", "深色", "Dark"),
                          ].map((s, i) => (
                            <option value={i} key={i}>
                              {s}
                            </option>
                          ))}
                        </select>
                      </div>
                    )}
                    {settingsTab === "providers" && (
                      <>
                        <h3>
                          {t(
                            "供应商与模型",
                            "供應商與模型",
                            "Providers and models",
                          )}
                        </h3>
                        {ps.map((a) => (
                          <div key={a.id} className="row">
                            <button
                              disabled={!!run}
                              className="option row"
                              onClick={() => wizard(a)}
                            >
                              {a.name} · {protocols[a.protocol]} (
                              {a.models.length}){" "}
                              {a.missingKey &&
                                t("需要密钥", "需要金鑰", "Key required")}{" "}
                              <Icon name="FilePenLine" />
                            </button>
                            {icon(
                              "Trash2",
                              t("移除供应商", "移除供應商", "Remove provider"),
                              async () => {
                                if (
                                  confirm(
                                    t(
                                      "移除供应商和密钥？",
                                      "移除供應商和金鑰？",
                                      "Delete provider and credentials?",
                                    ),
                                  )
                                ) {
                                  try {
                                    await invoke("forget", { id: a.id });
                                    providers(ps.filter((x) => x.id !== a.id));
                                  } catch (e) {
                                    fail(e);
                                  }
                                }
                              },
                              !!run,
                            )}
                          </div>
                        ))}
                        <button
                          className="option row"
                          disabled={!!run}
                          onClick={() => wizard()}
                        >
                          <Icon name="Plus" />
                          {connect}
                        </button>
                      </>
                    )}
                    {settingsTab === "data" && (
                      <LocalData
                        d={d}
                        c={c}
                        ps={ps}
                        t={t}
                        fail={fail}
                        update={update}
                        busy={!!run}
                        forget={(id) =>
                          providers((items) =>
                            items.map((a) =>
                              a.id === id ? { ...a, missingKey: true } : a,
                            ),
                          )
                        }
                      />
                    )}
                    {settingsTab === "prompts" && (
                      <Presets
                        d={d}
                        c={c}
                        update={update}
                        t={t}
                        select={(preset) => patch(c.id, { preset })}
                        fail={fail}
                      />
                    )}
                    <Preferences
                      page={settingsTab}
                      d={d}
                      c={c}
                      ps={ps}
                      fail={fail}
                      update={update}
                    />{" "}
                    {settingsTab === "display" && (
                      <details open className="pref">
                        <summary>
                          {t(
                            "外观与阅读",
                            "外觀與閱讀",
                            "Appearance and reading",
                          )}
                        </summary>
                        <label>
                          {t("正文字号", "正文字號", "Message font size")}{" "}
                          {d.appearance?.size || 14} px
                          <input
                            type="range"
                            min="12"
                            max="22"
                            value={d.appearance?.size || 14}
                            onChange={(e) =>
                              update({
                                appearance: {
                                  ...d.appearance,
                                  size: +e.target.value,
                                },
                              })
                            }
                          />
                        </label>
                        <label className="row">
                          <input
                            type="checkbox"
                            checked={!!d.appearance?.compact}
                            onChange={(e) =>
                              update({
                                appearance: {
                                  ...d.appearance,
                                  compact: e.target.checked,
                                },
                              })
                            }
                          />
                          {t("紧凑布局", "緊湊版面", "Compact layout")}
                        </label>
                        <label>
                          {t("思考内容", "思考內容", "Reasoning")}
                          <select
                            value={d.appearance?.thinking || "fold"}
                            onChange={(e) =>
                              update({
                                appearance: {
                                  ...d.appearance,
                                  thinking: e.target.value,
                                },
                              })
                            }
                          >
                            <option value="fold">
                              {t("默认折叠", "預設摺疊", "Collapsed")}
                            </option>
                            <option value="open">
                              {t("默认展开", "預設展開", "Expanded")}
                            </option>
                            <option value="hidden">
                              {t("不显示预览", "不顯示預覽", "Hide preview")}
                            </option>
                          </select>
                        </label>
                      </details>
                    )}
                    {settingsTab === "naming" && (
                      <>
                        <h3>{t("会话命名", "對話命名", "Chat titles")}</h3>
                        <label className="row">
                          <input
                            type="checkbox"
                            checked={d.auto}
                            onChange={(e) => update({ auto: e.target.checked })}
                          />
                          {t(
                            "截取首条消息，最多 24 字",
                            "截取首則訊息，最多 24 字",
                            "Use first 24 characters of first message",
                          )}
                        </label>
                      </>
                    )}
                    {settingsTab === "prompts" && (
                      <label>
                        {t(
                          "全局系统提示词",
                          "全域系統提示詞",
                          "Global system prompt",
                        )}
                        <textarea
                          rows={5}
                          value={d.prompt}
                          onChange={(e) => update({ prompt: e.target.value })}
                        />
                      </label>
                    )}
                    <small>
                      {t(
                        "聊天和图片保存在本机，API 密钥由 Windows DPAPI 保护。",
                        "對話與圖片儲存在本機，API 金鑰由 Windows DPAPI 保護。",
                        "Chats and images are stored locally. Keys use Windows DPAPI.",
                      )}
                    </small>
                  </div>
                </>
              )}
              {(layer === "model" || layer === "history") && (
                <input
                  autoFocus
                  placeholder={layer === "model" ? chooseModel : history}
                  value={query}
                  onChange={(e) => find(e.target.value)}
                />
              )}
              {layer === "model" && (
                <>
                  {ps.map((a) => (
                    <section key={a.id}>
                      <h3>
                        {a.name} · {protocols[a.protocol]}
                      </h3>
                      {a.models
                        .filter((m) => !a.extra?.disabled?.includes(m))
                        .sort(
                          (l, r) =>
                            Number(!!a.extra?.favorites?.includes(r)) -
                            Number(!!a.extra?.favorites?.includes(l)),
                        )
                        .filter((m) =>
                          (m + a.name)
                            .toLowerCase()
                            .includes(query.toLowerCase()),
                        )
                        .map((m) => (
                          <button
                            key={m}
                            className="row option"
                            disabled={!!run || a.missingKey}
                            onClick={() => switchTo(a, m)}
                          >
                            {a.extra?.favorites?.includes(m) && (
                              <Icon name="Star" />
                            )}
                            {m}
                            <span className="grow" />
                            {a.extra?.caps?.[m]?.image === "yes" && (
                              <small>{t("图片", "圖片", "Vision")}</small>
                            )}
                            {a.extra?.caps?.[m]?.tools === "yes" && (
                              <small>{t("工具", "工具", "Tools")}</small>
                            )}
                            {a.missingKey && (
                              <small>
                                {t("需要密钥", "需要金鑰", "Key required")}
                              </small>
                            )}
                            {p?.id === a.id && m === c.model && (
                              <Icon name="Check" />
                            )}
                          </button>
                        ))}
                    </section>
                  ))}
                  <button onClick={settingsPage}>{settings}</button>
                </>
              )}
              {layer === "history" && (
                <>
                  <div className="row">
                    {["", "archive", "trash"].map((f, i) => (
                      <button
                        key={i}
                        className={tab === f ? "active" : ""}
                        onClick={() => choose(f)}
                      >
                        {
                          [
                            t("最近", "最近", "Recent"),
                            t("归档", "封存", "Archive"),
                            t("回收站", "資源回收筒", "Trash"),
                          ][i]
                        }
                      </button>
                    ))}
                  </div>
                  {d.threads
                    .filter(
                      (x) =>
                        (x.trash ? "trash" : x.archive ? "archive" : "") ===
                          tab &&
                        ([title(x), x.folder]
                          .join(" ")
                          .toLowerCase()
                          .includes(query.toLowerCase()) ||
                          x.messages.some((m) => matches(m, query))),
                    )
                    .map((x) => (
                      <div className="row" key={x.id}>
                        <button
                          className="row option"
                          onClick={() => {
                            patch(x.id, { archive: false, trash: false });
                            select(x.id);
                            if (query)
                              goTo(
                                x.messages.findIndex((m) => matches(m, query)),
                              );
                          }}
                        >
                          {title(x)}
                          <small>{new Date(x.updated).toLocaleString()}</small>
                          {tab && t("恢复", "還原", "Restore")}
                        </button>
                        {tab === "trash" && (
                          <button
                            className="danger"
                            disabled={!!run}
                            onClick={() => {
                              if (
                                confirm(
                                  t(
                                    "永久删除会话、未共享的附件和撤销快照？磁盘文件保留。",
                                    "永久刪除對話、未共用的附件及復原快照？磁碟檔案會保留。",
                                    "Permanently delete chat, unshared attachments and undo snapshots? Files on disk will remain.",
                                  ) +
                                    "\n" +
                                    title(x),
                                )
                              )
                                update({
                                  threads: d.threads.filter(
                                    (v) => v.id !== x.id,
                                  ),
                                  purged: [...(d.purged || []), x.id],
                                });
                            }}
                          >
                            {t("永久删除", "永久刪除", "Delete permanently")}
                          </button>
                        )}
                      </div>
                    ))}
                </>
              )}
            </section>
          )}
        </div>
      )}
      {dropping && (
        <div className="overlay dropzone">
          <h2>
            <Icon name="Folder" size={32} />
            {t(
              "松开以打开文件夹或附加文件",
              "放開以開啟資料夾或附加檔案",
              "Drop a folder or attach a file",
            )}
          </h2>
        </div>
      )}
      {notice && (
        <div role="status" className="toast">
          {notice}
          {undo.current && (
            <button
              onClick={() => {
                undo.current?.();
                notify("");
              }}
            >
              {t("撤销", "復原", "Undo")}
            </button>
          )}
        </div>
      )}
    </>
  );
}
createRoot(document.querySelector("#root")!).render(<App />);
