import React, { useEffect, useState } from "react";
import { marked } from "marked";
import DOMPurify from "dompurify";
import { L, Icon } from "./base";
import { invoke } from "./lib";
type T = ReturnType<typeof L>;
export type View = string | { image: string } | { grid: string[][] };
export function Preview({ data, path, t }: { data: View; path: string; t: T }) {
  if (!data) return null;
  if (typeof data !== "string") {
    if ("image" in data)
      return <img className="imagePreview" alt={path} src={data.image} />;
    return (
      <div className="gridPreview">
        <table>
          <tbody>
            {data.grid.map((row, i) => (
              <tr key={i}>
                {row.map((cell, j) => (
                  <td key={j}>{cell}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    );
  }
  if (/\.(md|html?)$/i.test(path)) {
    const markup = /\.md$/i.test(path)
      ? marked.parse(data, { async: false })
      : data;
    const safe = DOMPurify.sanitize(markup, {
      ALLOWED_TAGS: [
        "b",
        "strong",
        "i",
        "em",
        "p",
        "ul",
        "ol",
        "li",
        "blockquote",
        "table",
        "thead",
        "tbody",
        "tr",
        "th",
        "td",
        "h1",
        "h2",
        "h3",
        "h4",
        "hr",
        "pre",
        "code",
        "br",
        "span",
        "div",
      ],
      ALLOWED_ATTR: [],
      ALLOW_DATA_ATTR: false,
      ALLOW_ARIA_ATTR: false,
    });
    return (
      <div className="gridPreview">
        <small>
          {t(
            "静态预览，脚本、链接和外部资源已禁用",
            "靜態預覽，已停用指令碼、連結及外部資源",
            "Static preview. Scripts, links and external resources disabled.",
          )}
        </small>
        <section
          className="markdown"
          dangerouslySetInnerHTML={{ __html: safe }}
        />
      </div>
    );
  }
  return <pre>{data}</pre>;
}
export function DirectorySummary({ folder, t }: { folder: string; t: T }) {
  const [data, set] = useState<{ count: number; excluded: number }>();
  useEffect(() => {
    let live = true;
    invoke<{ count: number; excluded: number }>("folder_summary", { folder })
      .then((v) => live && set(v))
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [folder]);
  return data ? (
    <p>
      <Icon name="Folder" />{" "}
      {t(
        "当前层级，最多统计 300 项",
        "目前層級，最多統計 300 項",
        "Top level, up to 300 entries",
      )}{" "}
      · {data.count} {t("可见", "可見", "visible")} · {data.excluded}{" "}
      {t("已排除", "已排除", "excluded")}
    </p>
  ) : null;
}
export function CodeCopy({
  html,
  t,
  fail,
}: {
  html: string;
  t: T;
  fail: (e: unknown) => void;
}) {
  const [copied, mark] = useState(-1);
  const parts = html.split(/(<pre><code>[\s\S]*?<\/code><\/pre>)/g);
  if (parts.length === 1)
    return (
      <div className="markdown" dangerouslySetInnerHTML={{ __html: html }} />
    );
  return (
    <div className="markdown">
      {parts.map((part, i) =>
        i % 2 ? (
          <div className="snippet" key={i}>
            <button
              onClick={(e) => {
                const code =
                  e.currentTarget.parentElement?.querySelector("code")
                    ?.textContent || "";
                navigator.clipboard
                  .writeText(code)
                  .then(() => {
                    mark(i);
                    setTimeout(() => mark(-1), 1800);
                  })
                  .catch(fail);
              }}
            >
              <Icon name={copied === i ? "Check" : "Copy"} size={14} />
              {copied === i
                ? t("已复制", "已複製", "Copied")
                : t("复制代码", "複製程式碼", "Copy code")}
            </button>
            <div dangerouslySetInnerHTML={{ __html: part }} />
          </div>
        ) : (
          <div
            key={i}
            dangerouslySetInnerHTML={{
              __html: DOMPurify.sanitize(part, { ALLOWED_ATTR: [] }),
            }}
          />
        ),
      )}
    </div>
  );
}
