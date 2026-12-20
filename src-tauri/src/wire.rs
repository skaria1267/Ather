//! Assemble provider-specific events without exposing unfinished tool arguments for execution.
use super::{
    json,
    network::{bounded_json, s},
    Result, Value,
};
use futures_util::StreamExt;
use std::{collections::BTreeMap, time::Instant};
use tauri::ipc::Channel;

#[derive(Default)]
struct Stream {
    text: String,
    thought: String,
    hidden: bool,
    signature: BTreeMap<usize, String>,
    blocks: BTreeMap<usize, Value>,
    args: BTreeMap<usize, String>,
    done: bool,
    reason: String,
    usage: Value,
    response: Option<Value>,
    events: u32,
    types: BTreeMap<String, u32>,
    first: Option<u128>,
    last: Option<u128>,
    first_text: Option<u128>,
}
fn append(v: &mut Value, x: &Value) {
    if let Some(t) = x.as_str() {
        *v = json!(s(v).to_owned() + t);
    }
}
impl Stream {
    fn ingest(&mut self, v: Value, protocol: &str, ms: u128) -> Result<()> {
        self.events += 1;
        let kind = s(&v["type"]);
        let label = if protocol == "chat" {
            let delta = &v["choices"][0]["delta"];
            if delta["tool_calls"].is_array() {
                "tool_calls"
            } else if delta["content"].is_string() {
                "content"
            } else if [
                "reasoning_content",
                "reasoning",
                "thinking",
                "reasoning_details",
            ]
            .iter()
            .any(|k| !delta[*k].is_null())
            {
                "reasoning_content"
            } else {
                "other"
            }
        } else if matches!(
            kind,
            "content_block_start"
                | "content_block_delta"
                | "content_block_stop"
                | "message_start"
                | "message_delta"
                | "message_stop"
                | "response.output_text.delta"
                | "response.reasoning_summary_text.delta"
                | "response.function_call_arguments.delta"
                | "response.output_item.added"
                | "response.output_item.done"
                | "response.completed"
                | "response.incomplete"
                | "error"
        ) {
            kind
        } else {
            "other"
        };
        *self.types.entry(label.to_owned()).or_default() += 1;
        let delta = &v["delta"];
        if !v["error"].is_null() || matches!(kind, "error" | "response.failed") {
            return Err("upstream".into());
        }
        let before = self.thought.len();
        for usage in [&v["usage"], &v["message"]["usage"], &v["response"]["usage"]] {
            if let Some(map) = usage.as_object() {
                for (k, x) in map {
                    self.usage[k] = x.clone()
                }
            }
        }
        let index = v["index"]
            .as_u64()
            .or_else(|| v["output_index"].as_u64())
            .unwrap_or(0) as usize;
        if index > 512 {
            return Err("size".into());
        }
        match protocol {
            "chat" => {
                let c = &v["choices"][0];
                let d = &c["delta"];
                let (text, thought, hidden) = super::reasoning::chat(d);
                self.text += &text;
                self.thought += &thought;
                self.hidden |= hidden;
                if let Some(f) = c["finish_reason"].as_str() {
                    if !f.is_empty() {
                        self.reason = f.into();
                        self.done = true
                    }
                }
                for call in d["tool_calls"].as_array().into_iter().flatten() {
                    let i = call["index"].as_u64().ok_or("format")? as usize;
                    if i >= 16 {
                        return Err("limit".into());
                    }
                    let item = self.blocks.entry(i).or_insert_with(
                        || json!({"type":"function","id":"","function":{"name":"","arguments":""}}),
                    );
                    if let Some(id) = call["id"].as_str() {
                        if !id.is_empty() {
                            if !s(&item["id"]).is_empty() && item["id"] != id {
                                return Err("format".into());
                            }
                            item["id"] = json!(id);
                        }
                    }
                    append(&mut item["function"]["name"], &call["function"]["name"]);
                    append(
                        &mut item["function"]["arguments"],
                        &call["function"]["arguments"],
                    );
                }
            }
            "claude" => match kind {
                "content_block_start" => {
                    let b = &v["content_block"];
                    if b["type"] == "text" {
                        self.text += s(&b["text"]);
                    }
                    if b["type"] == "thinking" {
                        self.thought += s(&b["thinking"]);
                    }
                    self.hidden |= b["type"] == "redacted_thinking";
                    self.blocks.insert(index, b.clone());
                }
                "content_block_delta" => {
                    let b = self.blocks.get_mut(&index).ok_or("format")?;
                    match s(&delta["type"]) {
                        "input_json_delta" => {
                            *self.args.entry(index).or_default() += s(&delta["partial_json"])
                        }
                        "signature_delta" => {
                            *self.signature.entry(index).or_default() += s(&delta["signature"])
                        }
                        "thinking_delta" => {
                            self.thought += s(&delta["thinking"]);
                            append(&mut b["thinking"], &delta["thinking"])
                        }
                        "citations_delta" => {
                            if !b["citations"].is_array() {
                                b["citations"] = json!([])
                            }
                            b["citations"]
                                .as_array_mut()
                                .unwrap()
                                .push(delta["citation"].clone())
                        }
                        _ => {
                            self.text += s(&delta["text"]);
                            append(&mut b["text"], &delta["text"])
                        }
                    }
                }
                "message_delta" => self.reason = s(&delta["stop_reason"]).into(),
                "message_stop" => self.done = true,
                _ => (),
            },
            "responses" => match kind {
                "response.output_item.added" => {
                    self.blocks.insert(index, v["item"].clone());
                }
                "response.output_item.done" => {
                    let (summary, hidden) = super::reasoning::response(&v["item"]);
                    self.hidden |= hidden;
                    if self.thought.is_empty() {
                        self.thought = summary;
                    }
                    self.blocks.insert(index, v["item"].clone());
                    self.args.remove(&index);
                }
                "response.function_call_arguments.delta" => {
                    *self.args.entry(index).or_default() += s(delta)
                }
                "response.function_call_arguments.done" => {
                    self.args.insert(index, s(&v["arguments"]).into());
                }
                "response.output_text.delta" | "response.refusal.delta" => self.text += s(delta),
                "response.reasoning_summary_text.delta" | "response.reasoning_text.delta" => {
                    self.thought += s(delta)
                }
                "response.reasoning_summary_text.done" | "response.reasoning_text.done"
                    if self.thought.is_empty() =>
                {
                    self.thought += s(&v["text"])
                }
                "response.completed" => {
                    self.done = true;
                    self.response = Some(v["response"].clone())
                }
                "response.incomplete" => return Err("limit".into()),
                _ => (),
            },
            _ => return Err("format".into()),
        }
        if self.thought.len() > before {
            self.first.get_or_insert(ms);
            self.last = Some(ms)
        }
        if !self.text.is_empty() {
            self.first_text.get_or_insert(ms);
        }
        if self.blocks.len() > 256 || self.text.len() + self.thought.len() > 4 * 1024 * 1024 {
            return Err("size".into());
        }
        Ok(())
    }
    fn preview(&self) -> Value {
        json!({"text":self.text,"thought":self.thought,"hidden":self.hidden,"events":self.events,"eventTypes":self.types,"thoughtMs":self.last.zip(self.first).map(|(l,f)|l-f),"latency":self.first_text})
    }
    fn finish(mut self, p: &str) -> Result<Value> {
        if !self.done {
            return Err("interrupted".into());
        }
        if matches!(self.reason.as_str(), "length" | "max_tokens") {
            return Err("limit".into());
        }
        if self.reason == "content_filter" {
            return Err("upstream".into());
        }
        if p == "chat" {
            let mut msg = json!({"role":"assistant","content":self.text});
            if !self.thought.is_empty() {
                msg["reasoning_content"] = json!(self.thought)
            }
            if !self.blocks.is_empty() {
                if self.reason != "tool_calls" {
                    return Err("interrupted".into());
                }
                msg["tool_calls"] = json!(self.blocks.into_values().collect::<Vec<_>>())
            }
            return Ok(
                json!({"choices":[{"message":msg,"finish_reason":self.reason}],"usage":self.usage}),
            );
        }
        for (i, partial) in self.args {
            let block = self.blocks.get_mut(&i).ok_or("format")?;
            if p == "claude" {
                if !partial.is_empty() {
                    block["input"] = serde_json::from_str(&partial).map_err(|_| "format")?
                }
            } else {
                block["arguments"] = json!(partial)
            }
        }
        for (i, sig) in self.signature {
            self.blocks.get_mut(&i).ok_or("format")?["signature"] = json!(sig);
        }
        let blocks: Vec<_> = self.blocks.into_values().collect();
        if p == "claude" {
            return Ok(json!({"content":blocks,"stop_reason":self.reason,"usage":self.usage}));
        }
        let mut resp = self.response.unwrap_or_else(|| json!({}));
        if !resp.is_object() {
            resp = json!({})
        }
        if resp["output"].as_array().is_none_or(Vec::is_empty) {
            resp["output"] = json!(blocks)
        }
        if resp["usage"].is_null() {
            resp["usage"] = self.usage
        }
        if !self.text.is_empty()
            && !resp["output"].as_array().unwrap().iter().any(|x| {
                x["type"] == "message" && x["content"].as_array().is_some_and(|c| !c.is_empty())
            })
        {
            resp["output"].as_array_mut().unwrap().push(json!({"type":"message","role":"assistant","content":[{"type":"output_text","text":self.text}]}));
        }
        Ok(resp)
    }
}

pub async fn receive(
    resp: reqwest::Response,
    provider: &super::Provider,
    stream: bool,
    ch: &Channel<Value>,
    start: Instant,
    previous: &super::reasoning::History,
) -> Result<(Value, Value)> {
    let p = provider.protocol.as_str();
    let tags = provider.extra["tags"] != false;
    let mime = resp
        .headers()
        .get("content-type")
        .and_then(|v| v.to_str().ok())
        .unwrap_or("");
    let streaming = mime.contains("event-stream") || (stream && !mime.contains("json"));
    let id = ["x-request-id", "request-id"]
        .iter()
        .find_map(|k| resp.headers().get(*k)?.to_str().ok())
        .filter(|s| {
            s.len() < 100
                && s.bytes()
                    .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'-' | b'_'))
        });
    let _ = ch.send(
        json!({"status":resp.status().as_u16(),"requestId":id,"protocol":p,"stream":streaming}),
    );
    if !streaming {
        let data = bounded_json(resp).await?;
        let reason = [
            &data["choices"][0]["finish_reason"],
            &data["stop_reason"],
            &data["status"],
        ]
        .into_iter()
        .find_map(|x| x.as_str())
        .filter(|s| s.len() < 48 && s.chars().all(|c| c.is_ascii_alphabetic() || c == '_'));
        let _ = ch.send(
            json!({"finish":reason,"latency":start.elapsed().as_millis(),"eventTypes":{"json":1}}),
        );
        return Ok((data, Value::Null));
    }
    let mut source = resp.bytes_stream();
    let mut a = Stream::default();
    let mut buf = vec![];
    let mut total = 0;
    let mut tick = Instant::now();
    let read: Result<()> = async {
        'events: while let Some(chunk) = source.next().await {
            let data = chunk.map_err(|_| "interrupted")?;
            total += data.len();
            if total > 16 * 1024 * 1024 {
                return Err("size".into());
            }
            buf.extend_from_slice(&data);
            let mut from = 0;
            while let Some(n) = buf[from..].iter().position(|b| *b == b'\n') {
                let line = std::str::from_utf8(&buf[from..from + n]).map_err(|_| "format")?;
                from += n + 1;
                let Some(raw) = line.strip_prefix("data:").map(str::trim) else {
                    continue;
                };
                if raw == "[DONE]" {
                    if p == "chat" {
                        a.done = true;
                    }
                    break 'events;
                }
                if raw.is_empty() {
                    continue;
                }
                a.ingest(
                    serde_json::from_str(raw).map_err(|_| "format")?,
                    p,
                    start.elapsed().as_millis(),
                )?;
                if a.events == 1 || tick.elapsed().as_millis() > 55 {
                    let _ = ch.send(previous.display(a.preview(), tags, &Value::Null));
                    tick = Instant::now()
                }
                if a.done && p != "chat" {
                    break 'events;
                }
            }
            buf.drain(..from);
        }
        Ok(())
    }
    .await;
    let _ = ch.send(previous.display(a.preview(), tags, &Value::Null));
    read?;
    let reason = if a.reason.is_empty() && a.done {
        "completed"
    } else {
        &a.reason
    };
    let _ = ch.send(json!({"finish":reason}));
    let mut visible = a.preview();
    super::config::parse_think(&mut visible, tags);
    Ok((a.finish(p)?, visible))
}
#[test]
fn interleaved() {
    let mut a = Stream::default();
    for (i, part) in [(0, "{\"x\":"), (1, "{\"x\":"), (1, "2}"), (0, "1}")] {
        let mut c = json!({"index":i,"function":{"arguments":part}});
        if part.ends_with(':') {
            c["id"] = json!(format!("c{i}"));
            c["function"]["name"] = json!("test");
        }
        a.ingest(json!({"choices":[{"delta":{"tool_calls":[c]}}]}), "chat", 0)
            .unwrap();
    }
    a.ingest(
        json!({"choices":[{"finish_reason":"tool_calls","delta":{}}]}),
        "chat",
        1,
    )
    .unwrap();
    let v = a.finish("chat").unwrap();
    for i in 0..2 {
        assert_eq!(
            v["choices"][0]["message"]["tool_calls"][i]["function"]["arguments"],
            format!("{{\"x\":{}}}", i + 1)
        );
    }
}
#[test]
fn claude_blocks() {
    let mut a = Stream::default();
    for v in [
        json!({"type":"content_block_start","index":0,"content_block":{"type":"thinking","thinking":""}}),
        json!({"type":"content_block_delta","index":0,"delta":{"type":"signature_delta","signature":"sig"}}),
        json!({"type":"content_block_start","index":1,"content_block":{"type":"tool_use","id":"t","input":{}}}),
        json!({"type":"content_block_delta","index":1,"delta":{"type":"input_json_delta","partial_json":"{\"a\":1}"}}),
        json!({"type":"message_stop"}),
    ] {
        a.ingest(v, "claude", 0).unwrap()
    }
    let v = a.finish("claude").unwrap();
    assert_eq!(v["content"][0]["signature"], "sig");
    assert_eq!(v["content"][1]["input"]["a"], 1);
}
#[test]
fn responses_calls() {
    let mut a = Stream::default();
    for v in [
        json!({"type":"response.output_item.added","item":{"type":"function_call","call_id":"x"}}),
        json!({"type":"response.function_call_arguments.delta","delta":"{}"}),
        json!({"type":"response.completed","response":{"output":[]}}),
    ] {
        a.ingest(v, "responses", 0).unwrap()
    }
    assert_eq!(
        a.finish("responses").unwrap()["output"][0]["arguments"],
        "{}"
    );
    assert!(Stream::default().finish("chat").is_err())
}
