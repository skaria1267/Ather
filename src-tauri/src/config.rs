use super::{json, network::*, Provider, Result, Value};
use reqwest::{Client, RequestBuilder, Url};
fn object(raw: &Value) -> Result<Value> {
    let text = s(raw).trim();
    if text.is_empty() {
        return Ok(json!({}));
    }
    if text.len() > 16000 {
        return Err("size".into());
    }
    let v: Value = serde_json::from_str(text).map_err(|_| "format")?;
    if !v.is_object() {
        return Err("format".into());
    }
    Ok(v)
}
pub fn headers(mut r: RequestBuilder, p: &Provider) -> Result<RequestBuilder> {
    let extras = object(&p.extra["headers"])?;
    for (name, value) in extras.as_object().unwrap() {
        let key = name.to_ascii_lowercase();
        if key == p.header.to_ascii_lowercase()
            || ![
                "openai-organization",
                "openai-project",
                "anthropic-beta",
                "http-referer",
                "x-title",
                "x-app-name",
                "x-client-name",
                "openai-beta",
                "user-agent",
            ]
            .contains(&key.as_str())
        {
            return Err("header".into());
        }
        r = r.header(
            reqwest::header::HeaderName::from_bytes(name.as_bytes()).map_err(|_| "header")?,
            reqwest::header::HeaderValue::from_str(value.as_str().ok_or("header")?)
                .map_err(|_| "header")?,
        );
    }
    Ok(r)
}
pub fn http(p: &Provider, default: u64) -> Result<Client> {
    let secs = p.extra["timeout"].as_u64().unwrap_or(default).clamp(5, 600);
    let mut c = Client::builder()
        .timeout(std::time::Duration::from_secs(secs))
        .connect_timeout(std::time::Duration::from_secs(15))
        .redirect(reqwest::redirect::Policy::none());
    let proxy = s(&p.extra["proxy"]).trim();
    if !proxy.is_empty() {
        let u = Url::parse(proxy).map_err(|_| "address")?;
        if !u.username().is_empty()
            || u.password().is_some()
            || u.query().is_some()
            || u.fragment().is_some()
            || !matches!(u.scheme(), "https" | "http")
        {
            return Err("address".into());
        }
        c = c.proxy(reqwest::Proxy::all(u).map_err(|_| "address")?);
    }
    c.build().map_err(|_| "network".into())
}
pub fn apply(p: &Provider, body: &mut Value) -> Result<()> {
    let extras = object(&p.extra["body"])?;
    for (key, value) in extras.as_object().unwrap() {
        if ![
            "temperature",
            "top_p",
            "max_tokens",
            "max_output_tokens",
            "max_completion_tokens",
            "reasoning_effort",
            "presence_penalty",
            "frequency_penalty",
            "seed",
            "top_k",
            "stop",
            "stop_sequences",
            "thinking",
            "reasoning",
            "include_usage",
            "stream_options",
            "verbosity",
            "parallel_tool_calls",
            "enable_thinking",
        ]
        .contains(&key.as_str())
        {
            return Err("header".into());
        }
        if key == "stream_options" && body["stream"] != true {
            continue;
        }
        body[key] = value.clone()
    }
    if p.protocol == "claude" && matches!(p.cache.as_str(), "break5" | "break60") {
        let ttl = if p.cache == "break60" { "1h" } else { "5m" };
        if let Some(prompt) = body["system"].as_str() {
            body["system"] = json!([{"type":"text","text":prompt,"cache_control":{"type":"ephemeral","ttl":ttl}}])
        }
        if let Some(arr) = body["messages"].as_array_mut() {
            if arr.len() >= 3 {
                let i = arr.len() - 2;
                let msg = &mut arr[i];
                if let Some(text) = msg["content"].as_str() {
                    msg["content"] = json!([{"type":"text","text":text,"cache_control":{"type":"ephemeral","ttl":ttl}}])
                }
            }
        }
    }
    if p.protocol != "claude" && p.cache == "24h" {
        body["prompt_cache_key"] = json!(format!("aether-{}", p.id));
        body["prompt_cache_retention"] = json!("24h")
    }
    Ok(())
}
pub fn effort(p: &mut Provider, model: &str, choice: &str) -> Result<()> {
    if choice.is_empty() || p.extra["caps"][model]["thinking"] == "no" {
        return Ok(());
    }
    if !(matches!(choice, "off" | "low" | "medium" | "high")
        || (p.protocol == "claude" && choice == "adaptive"))
    {
        return Err("config".into());
    }
    let mut body = object(&p.extra["body"])?;
    let value = if choice == "off" { "none" } else { choice };
    match p.protocol.as_str() {
        "claude" => {
            let budget = match choice {
                "low" => 1024,
                "medium" => 4096,
                "high" => 8192,
                _ => 0,
            };
            body["thinking"] = if choice == "adaptive" {
                json!({"type":"adaptive","display":"summarized"})
            } else if budget == 0 {
                json!({"type":"disabled"})
            } else {
                json!({"type":"enabled","budget_tokens":budget})
            };
            if budget > 0 || choice == "adaptive" {
                let max = body["max_tokens"].as_i64().unwrap_or(4096);
                body["max_tokens"] = json!(max.max(budget + 2048));
                for k in ["temperature", "top_p", "top_k"] {
                    body.as_object_mut().unwrap().remove(k);
                }
            }
        }
        "responses" => {
            if !body["reasoning"].is_object() {
                body["reasoning"] = json!({})
            }
            if choice != "off" && body["reasoning"]["summary"].is_null() {
                body["reasoning"]["summary"] = json!("auto")
            }
            body["reasoning"]["effort"] = json!(value)
        }
        _ => body["reasoning_effort"] = json!(value),
    }
    p.extra["body"] = json!(body.to_string());
    Ok(())
}
pub fn parse_think(v: &mut Value, parse: bool) {
    if !parse {
        return;
    }
    let mut raw = s(&v["text"]).trim_start();
    let mut parts = vec![s(&v["thought"])];
    loop {
        let (rest, end) = if let Some(rest) = raw.strip_prefix("<think>") {
            (rest, "</think>")
        } else if let Some(rest) = raw.strip_prefix("<thinking>") {
            (rest, "</thinking>")
        } else {
            break;
        };
        let (thought, body) = rest.split_once(end).unwrap_or((rest, ""));
        parts.push(thought.trim());
        raw = body.trim_start();
    }
    if parts.len() > 1 {
        let body = raw.to_owned();
        let thought = parts
            .into_iter()
            .filter(|x| !x.is_empty())
            .collect::<Vec<_>>()
            .join("\n\n");
        v["thought"] = json!(thought);
        v["text"] = json!(body);
    }
}
pub fn redact(value: &mut Value) {
    match value {
        Value::Array(items) => {
            for item in items {
                redact(item)
            }
        }
        Value::Object(obj) => {
            for (k, v) in obj {
                if matches!(
                    k.as_str(),
                    "signature"
                        | "encrypted_content"
                        | "data"
                        | "authorization"
                        | "api_key"
                        | "key"
                        | "cookie"
                        | "x-api-key"
                ) {
                    *v = json!("[redacted]")
                } else {
                    redact(v)
                }
            }
        }
        Value::String(x) if x.starts_with("data:image/") => *x = "[image]".into(),
        _ => {}
    }
}
#[test]
fn privacy() {
    let mut v = json!({"text":"<think>abc</think>","a":[{"url":"data:image/png;base64,TEST","key":"TEST"}]});
    parse_think(&mut v, true);
    assert_eq!(v["text"], "");
    assert_eq!(v["thought"], "abc");
    redact(&mut v);
    assert!(!v.to_string().contains("TEST"))
}
