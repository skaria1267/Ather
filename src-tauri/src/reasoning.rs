//! Only display public text fields. Never stringify unknown blocks, data or signatures.
use super::{json, network::s, Value};

fn visible(v: &Value, hidden: &mut bool) -> String {
    if let Some(items) = v.as_array() {
        return items.iter().map(|x| visible(x, hidden)).collect();
    }
    if let Some(t) = v.as_str() {
        return t.to_owned();
    }
    match s(&v["type"]) {
        "reasoning.encrypted" | "redacted_thinking" | "encrypted" => {
            *hidden = true;
            return String::new();
        }
        "" | "thinking" | "reasoning" | "reasoning.text" | "reasoning.summary"
        | "reasoning_text" | "summary_text" | "text" => (),
        _ => return String::new(),
    }
    for k in ["thinking", "text", "summary", "content"] {
        if !v[k].is_null() {
            let t = visible(&v[k], hidden);
            if !t.is_empty() {
                return t;
            }
        }
    }
    String::new()
}

pub fn chat(m: &Value) -> (String, String, bool) {
    let mut text = s(&m["content"]).to_owned();
    let mut hidden = false;
    let mut blocks = String::new();
    for b in m["content"].as_array().into_iter().flatten() {
        match s(&b["type"]) {
            "text" | "output_text" => text += s(&b["text"]),
            "thinking"
            | "reasoning"
            | "reasoning_text"
            | "redacted_thinking"
            | "reasoning.encrypted"
            | "reasoning.summary"
            | "reasoning.text" => blocks += &visible(b, &mut hidden),
            _ => (),
        }
    }
    let mut thought = String::new();
    for k in [
        "reasoning_content",
        "reasoning",
        "thinking",
        "reasoning_details",
    ] {
        let part = visible(&m[k], &mut hidden);
        if thought.is_empty() {
            thought = part
        }
    }
    if thought.is_empty() {
        thought = blocks
    }
    (text, thought, hidden)
}

pub fn response(item: &Value) -> (String, bool) {
    let mut hidden = item["encrypted_content"].is_string();
    let mut t = visible(&item["summary"], &mut hidden);
    if t.is_empty() && item["type"] == "reasoning" {
        t = visible(&item["content"], &mut hidden);
    }
    (t, hidden)
}

// Keep presentation history separate from the raw items replayed to tool APIs.
#[derive(Default)]
pub struct History {
    thought: String,
    hidden: bool,
    ms: Option<u64>,
}
impl History {
    pub fn display(&self, mut v: Value, parse: bool, stream: &Value) -> Value {
        super::config::parse_think(&mut v, parse);
        let mut part = s(&v["thought"]);
        if part.trim().is_empty() {
            part = s(&stream["thought"])
        }
        let joined = if self.thought.is_empty() {
            part.to_owned()
        } else if part.is_empty() {
            self.thought.clone()
        } else {
            format!("{}\n\n{}", self.thought, part)
        };
        v["thought"] = json!(joined);
        v["hidden"] = json!(self.hidden || v["hidden"] == true || stream["hidden"] == true);
        if let Some(ms) = v["thoughtMs"]
            .as_u64()
            .or_else(|| stream["thoughtMs"].as_u64())
        {
            v["thoughtMs"] = json!(self.ms.unwrap_or_default() + ms);
        } else if let Some(ms) = self.ms {
            v["thoughtMs"] = json!(ms);
        }
        v
    }
    pub fn remember(&mut self, v: &Value) {
        self.thought = s(&v["thought"]).to_owned();
        self.hidden = v["hidden"] == true;
        self.ms = v["thoughtMs"].as_u64();
    }
}

#[test]
fn relay_variants() {
    let m = json!({"reasoning_content":"","reasoning":[{"type":"reasoning.summary","summary":"visible"}],"reasoning_details":[{"type":"reasoning.encrypted","data":"secret"}],"content":[{"type":"text","text":"answer"}]});
    assert_eq!(chat(&m), ("answer".into(), "visible".into(), true));
    assert_eq!(
        chat(
            &json!({"content":[{"type":"thinking","thinking":"ok","signature":"never"},{"type":"redacted_thinking","text":"never"}]})
        ),
        ("".into(), "ok".into(), true)
    );
    assert_eq!(
        chat(&json!({"reasoning_content":"one","reasoning":"one"})).1,
        "one"
    );
}
#[test]
fn tool_rounds_and_stream_fallback() {
    let mut h = History::default();
    let first = h.display(json!({"thought":"abc","thoughtMs":2}), true, &Value::Null);
    h.remember(&first);
    let summary = h.display(
        json!({"thought":"","text":"answer"}),
        true,
        &json!({"thought":"def","thoughtMs":3}),
    );
    assert_eq!(summary["thought"], "abc\n\ndef");
    assert_eq!(summary["thoughtMs"], 5);
}
