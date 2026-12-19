use super::{json, Msg, Provider, Result, Value};
use futures_util::StreamExt;
use reqwest::{Client, RequestBuilder, Response, Url};
use std::time::Duration;
pub fn endpoints(p: &Provider) -> Result<(String, String)> {
    let u = Url::parse(p.base.trim()).map_err(|_| "address")?;
    let host = u.host_str().ok_or("address")?;
    if !u.username().is_empty()
        || u.password().is_some()
        || u.query().is_some()
        || u.fragment().is_some()
    {
        return Err("address".into());
    }
    if u.scheme() != "https"
        && !(u.scheme() == "http" && matches!(host, "localhost" | "127.0.0.1" | "[::1]"))
    {
        return Err("https".into());
    }
    let suffix = match p.protocol.as_str() {
        "chat" => "/chat/completions",
        "responses" => "/responses",
        "claude" => "/messages",
        _ => return Err("config".into()),
    };
    if p.auth == "custom"
        && (!p.header.to_ascii_lowercase().starts_with("x-")
            || p.header.eq_ignore_ascii_case("x-api-key")
            || reqwest::header::HeaderName::from_bytes(p.header.as_bytes()).is_err())
    {
        return Err("header".into());
    }
    let raw = u.as_str().trim_end_matches('/');
    let base = match raw.strip_suffix(suffix) {
        Some(b) => b.into(),
        None if raw.ends_with("/v1") => raw.to_owned(),
        None => format!("{raw}/v1"),
    };
    Ok((
        if p.raw {
            raw.into()
        } else {
            format!("{base}{suffix}")
        },
        format!("{base}/models"),
    ))
}
fn client(timeout: u64) -> Result<Client> {
    Client::builder()
        .timeout(Duration::from_secs(timeout))
        .connect_timeout(Duration::from_secs(15))
        .redirect(reqwest::redirect::Policy::none())
        .build()
        .map_err(|_| "network".into())
}
async fn request(r: RequestBuilder, p: &Provider, k: &str) -> Result<Response> {
    let mut r = match p.auth.as_str() {
        "none" => r,
        "x-api-key" => r.header("x-api-key", k),
        "custom" => r.header(p.header.as_str(), k),
        "bearer" => r.bearer_auth(k),
        _ => return Err("header".into()),
    };
    if p.protocol == "claude" {
        r = r.header("anthropic-version", "2023-06-01")
    }
    let response = r
        .send()
        .await
        .map_err(|e| if e.is_timeout() { "timeout" } else { "network" })?;
    if !response.status().is_success() {
        return Err(format!("HTTP {}", response.status().as_u16()));
    }
    Ok(response)
}
async fn bounded_json(mut r: Response) -> Result<Value> {
    let mut buf = Vec::new();
    while let Some(chunk) = r.chunk().await.map_err(|_| "interrupted")? {
        if buf.len() + chunk.len() > 16 * 1024 * 1024 {
            return Err("size".into());
        }
        buf.extend_from_slice(&chunk)
    }
    serde_json::from_slice(&buf).map_err(|_| {
        if buf.is_empty() {
            "empty".into()
        } else {
            "format".into()
        }
    })
}
pub async fn models(p: Provider, k: String) -> Result<Vec<String>> {
    let mut url = Url::parse(&endpoints(&p)?.1).map_err(|_| "address")?;
    let c = client(25)?;
    let mut models = vec![];
    for _ in 0..20 {
        let resp = request(c.get(url.clone()), &p, &k).await?;
        let v = bounded_json(resp).await?;
        let Some(data) = v["data"].as_array() else {
            break;
        };
        let before = models.len();
        for row in data {
            if let Some(id) = row["id"].as_str() {
                if !id.is_empty() && !models.iter().any(|s| s == id) {
                    models.push(id.to_owned())
                }
            }
        }
        if before == models.len() || v["has_more"] != true {
            break;
        }
        let Some(last) = v["last_id"]
            .as_str()
            .or_else(|| models.last().map(String::as_str))
        else {
            break;
        };
        url.query_pairs_mut().clear().append_pair(
            if p.protocol == "claude" {
                "after_id"
            } else {
                "after"
            },
            last,
        );
    }
    Ok(models)
}
fn payload(
    p: &Provider,
    model: String,
    history: Vec<Msg>,
    prompt: String,
    stream: bool,
) -> Result<Value> {
    let mut b = json!({"model":model,"stream":stream});
    let mut messages = vec![];
    if p.protocol == "claude" {
        b["max_tokens"] = json!(4096);
        if matches!(p.cache.as_str(), "5m" | "1h") {
            b["cache_control"] = json!({"type":"ephemeral","ttl":p.cache})
        }
    } else if p.cache == "opt" {
        b["prompt_cache_key"] = json!(format!("aether-{}", p.id))
    }
    if !prompt.trim().is_empty() {
        match p.protocol.as_str() {
            "claude" => b["system"] = json!(prompt),
            "responses" => b["instructions"] = json!(prompt),
            _ => messages.push(json!({"role":"system","content":prompt})),
        }
    }
    for m in history {
        if !matches!(m.role.as_str(), "user" | "assistant") {
            return Err("format".into());
        }
        let mut content = json!(m.text);
        if !m.image.is_empty() {
            let (kind, data) = m.image.split_once(',').ok_or("image")?;
            if m.role != "user"
                || !matches!(
                    kind,
                    "data:image/jpeg;base64" | "data:image/png;base64" | "data:image/webp;base64"
                )
                || data.len() > 8 * 1024 * 1024
            {
                return Err("image".into());
            }
            let image = match p.protocol.as_str() {
                "claude" => {
                    json!({"type":"image","source":{"type":"base64","media_type":kind.trim_start_matches("data:").trim_end_matches(";base64"),"data":data}})
                }
                "responses" => json!({"type":"input_image","image_url":m.image}),
                _ => json!({"type":"image_url","image_url":{"url":m.image}}),
            };
            let mut parts = vec![image];
            if !m.text.is_empty() {
                let t = if p.protocol == "responses" {
                    "input_text"
                } else {
                    "text"
                };
                parts.push(json!({"type":t,"text":m.text}))
            }
            content = json!(parts);
        }
        messages.push(json!({"role":m.role,"content":content}));
    }
    if p.protocol == "responses" {
        b["input"] = json!(messages);
        b["store"] = json!(false)
    } else {
        b["messages"] = json!(messages)
    }
    Ok(b)
}
#[derive(Default)]
struct Reply {
    text: String,
    thought: String,
    usage: Value,
    finished: bool,
    count: usize,
    hidden: bool,
}
fn s(v: &Value) -> &str {
    v.as_str().unwrap_or("")
}
impl Reply {
    fn accept(&mut self, v: &Value) -> Result<()> {
        self.count += 1;
        let kind = s(&v["type"]);
        if kind == "error" || !v["error"].is_null() || kind == "response.failed" {
            return Err("upstream".into());
        }
        for u in [&v["usage"], &v["message"]["usage"], &v["response"]["usage"]] {
            if let Some(map) = u.as_object() {
                if !self.usage.is_object() {
                    self.usage = json!({})
                }
                for (k, n) in map {
                    if n.is_number() {
                        self.usage[k] = n.clone()
                    } else if k.ends_with("_details") {
                        if let Some(m) = n.as_object() {
                            for (a, y) in m {
                                if y.is_number() {
                                    self.usage[a] = y.clone()
                                }
                            }
                        }
                    }
                }
            }
        }
        if let Some(c) = v["choices"].as_array().and_then(|a| a.first()) {
            let m = if c["delta"].is_object() {
                &c["delta"]
            } else {
                &c["message"]
            };
            self.text += s(&m["content"]);
            self.thought += m["reasoning_content"]
                .as_str()
                .unwrap_or(s(&m["reasoning"]));
            if m["tool_calls"].is_array() {
                return Err("tool".into());
            }
            match s(&c["finish_reason"]) {
                "" => {}
                "length" => return Err("limit".into()),
                "tool_calls" => return Err("tool".into()),
                "content_filter" => return Err("upstream".into()),
                _ => self.finished = true,
            }
        }
        match kind {
            "response.output_text.delta" | "response.refusal.delta" => self.text += s(&v["delta"]),
            "response.reasoning_summary_text.delta" => self.thought += s(&v["delta"]),
            "response.completed" => {
                self.finished = true;
                self.output(&v["response"])
            }
            "response.incomplete" => return Err("limit".into()),
            "message_stop" => self.finished = true,
            "content_block_delta" => {
                self.text += s(&v["delta"]["text"]);
                self.thought += s(&v["delta"]["thinking"])
            }
            _ => {}
        }
        if v["output"].is_array() {
            self.output(v)
        }
        if v["status"] == "incomplete"
            || v["stop_reason"] == "max_tokens"
            || v["delta"]["stop_reason"] == "max_tokens"
        {
            return Err("limit".into());
        }
        for block in v["content"]
            .as_array()
            .into_iter()
            .flatten()
            .chain(std::iter::once(&v["content_block"]))
        {
            match s(&block["type"]) {
                "text" => self.text += s(&block["text"]),
                "thinking" => self.thought += s(&block["thinking"]),
                "redacted_thinking" => self.hidden = true,
                "tool_use" => return Err("tool".into()),
                _ => {}
            }
        }
        Ok(())
    }
    fn output(&mut self, v: &Value) {
        let mut answer = String::new();
        let mut summary = String::new();
        for o in v["output"].as_array().into_iter().flatten() {
            for b in o["content"].as_array().into_iter().flatten() {
                answer += s(&b["text"]);
                answer += s(&b["refusal"])
            }
            for b in o["summary"].as_array().into_iter().flatten() {
                summary += s(&b["text"])
            }
            if o["encrypted_content"].is_string() {
                self.hidden = true
            }
        }
        if self.text.is_empty() {
            self.text = answer
        }
        if self.thought.is_empty() {
            self.thought = summary
        }
    }
    fn snapshot(&self) -> Value {
        json!({"text":self.text,"thought":self.thought,"hidden":self.hidden,"usage":self.usage,"events":self.count})
    }
}
pub async fn send(
    p: Provider,
    k: String,
    model: String,
    history: Vec<Msg>,
    prompt: String,
    plain: bool,
    channel: tauri::ipc::Channel<Value>,
) -> Result<Value> {
    let target = endpoints(&p)?.0;
    let b = payload(&p, model, history, prompt, p.stream && !plain)?;
    let resp = request(client(300)?.post(target).json(&b), &p, &k).await?;
    let mut a = Reply::default();
    let ct = resp
        .headers()
        .get("content-type")
        .and_then(|h| h.to_str().ok())
        .unwrap_or("");
    if ct.contains("event-stream") || (p.stream && !plain && !ct.contains("json")) {
        let mut stream = resp.bytes_stream();
        let mut buf = Vec::new();
        let mut total = 0;
        let mut tick = std::time::Instant::now();
        'outer: while let Some(chunk) = stream.next().await {
            let data = chunk.map_err(|_| "interrupted")?;
            total += data.len();
            if total > 16 * 1024 * 1024 {
                return Err("size".into());
            }
            buf.extend_from_slice(&data);
            while let Some(n) = buf.iter().position(|x| *x == b'\n') {
                let line = buf.drain(..=n).collect::<Vec<_>>();
                let line = std::str::from_utf8(&line).map_err(|_| "format")?;
                let Some(event) = line.strip_prefix("data:").map(str::trim) else {
                    continue;
                };
                if event == "[DONE]" {
                    a.finished = true;
                    break 'outer;
                }
                if event.is_empty() {
                    continue;
                }
                let v: Value = serde_json::from_str(event).map_err(|_| "format")?;
                let result = a.accept(&v);
                if a.count == 1 || tick.elapsed().as_millis() >= 40 || result.is_err() {
                    let _ = channel.send(a.snapshot());
                    tick = std::time::Instant::now()
                }
                result?;
            }
        }
        let _ = channel.send(a.snapshot());
        if !a.finished {
            return Err("interrupted".into());
        }
    } else {
        let v = bounded_json(resp).await?;
        let result = a.accept(&v);
        let _ = channel.send(a.snapshot());
        result?
    }
    if a.text.trim().is_empty() {
        return Err("empty".into());
    }
    Ok(a.snapshot())
}
#[cfg(test)]
mod tests {
    use super::*;
    fn provider(base: &str) -> Provider {
        Provider {
            id: "p".into(),
            name: "p".into(),
            base: base.into(),
            protocol: "chat".into(),
            auth: "bearer".into(),
            header: String::new(),
            models: vec![],
            stream: true,
            raw: false,
            cache: String::new(),
        }
    }
    #[test]
    fn urls() {
        for path in ["", "/v1", "/v1/chat/completions/"] {
            assert_eq!(
                endpoints(&provider(&format!("https://example.org{path}")))
                    .unwrap()
                    .0,
                "https://example.org/v1/chat/completions"
            )
        }
        assert!(endpoints(&provider("http://example.org")).is_err());
        assert!(endpoints(&provider("http://127.0.0.1:8000")).is_ok());
    }
    #[test]
    fn parse_stream() {
        let mut a = Reply::default();
        a.accept(&json!({"choices":[{"delta":{"content":"测试"}}]}))
            .unwrap();
        assert!(!a.finished);
        a.accept(&json!({"choices":[{"delta":{},"finish_reason":"stop"}]}))
            .unwrap();
        assert_eq!(a.text, "测试");
        assert!(a.finished)
    }
    #[test]
    fn other_protocols() {
        let mut a = Reply::default();
        a.accept(&json!({"type":"response.output_text.delta","delta":"A"}))
            .unwrap();
        a.accept(&json!({"type":"response.completed","response":{"output":[{"content":[{"text":"A"}]}]}})).unwrap();
        assert_eq!(a.text, "A");
        let mut b = Reply::default();
        b.accept(&json!({"content":[{"type":"text","text":"B"}]}))
            .unwrap();
        assert_eq!(b.text, "B");
    }
}
