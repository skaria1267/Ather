use super::{json, Result, Value};
use reqwest::{Client, Url};
use std::{
    net::{IpAddr, ToSocketAddrs},
    time::Duration,
};
fn public(ip: IpAddr) -> bool {
    match ip {
        IpAddr::V4(v) => {
            let [a, b, _, _] = v.octets();
            !(v.is_loopback()
                || v.is_private()
                || v.is_link_local()
                || v.is_documentation()
                || a == 0
                || a >= 224
                || a == 100 && (64..128).contains(&b)
                || a == 198 && matches!(b, 18 | 19)
                || a == 192 && b == 0
                || v.octets() == [168, 63, 129, 16])
        }
        IpAddr::V6(v) => {
            let [a, b, ..] = v.segments();
            (0x2000..0x4000).contains(&a)
                && a != 0x2002
                && !(a == 0x2001 && (b == 0xdb8 || b < 0x200))
        }
    }
}
pub fn valid(raw: &str) -> Result<Url> {
    let u = Url::parse(raw).map_err(|_| "address")?;
    if u.scheme() != "https"
        || u.port().is_some()
        || !u.username().is_empty()
        || u.password().is_some()
        || u.host_str().is_none()
        || raw.len() > 2048
    {
        return Err("blocked".into());
    }
    Ok(u)
}
async fn fetch(mut u: Url) -> Result<(Url, String)> {
    for _ in 0..4 {
        let host = u.host_str().ok_or("address")?.to_owned();
        let name = host.clone();
        let ips = tokio::task::spawn_blocking(move || {
            (name.trim_matches(['[', ']']), 443)
                .to_socket_addrs()
                .map(|i| i.collect::<Vec<_>>())
        })
        .await
        .map_err(|_| "network")?
        .map_err(|_| "network")?;
        if ips
            .iter()
            .any(|x| matches!(x.ip(), IpAddr::V4(a) if matches!(a.octets(),[198, 18|19, _, _])))
        {
            return Err("web_virtual".into());
        }
        if ips.is_empty() || ips.iter().any(|x| !public(x.ip())) {
            return Err("web_network".into());
        }
        let c = Client::builder()
            .no_proxy()
            .timeout(Duration::from_secs(15))
            .redirect(reqwest::redirect::Policy::none())
            .resolve_to_addrs(&host, &ips)
            .build()
            .map_err(|_| "network")?;
        let mut res = c.get(u.clone()).send().await.map_err(|_| "network")?;
        if res.status().is_redirection() {
            let loc = res
                .headers()
                .get("location")
                .and_then(|s| s.to_str().ok())
                .ok_or("address")?;
            let next = valid(u.join(loc).map_err(|_| "web_redirect")?.as_str())
                .map_err(|_| "web_redirect")?;
            if next.origin() != u.origin() {
                return Err("web_redirect".into());
            }
            u = next;
            continue;
        }
        if !res.status().is_success() {
            return Err(format!("HTTP {}", res.status().as_u16()));
        }
        let mime = res
            .headers()
            .get("content-type")
            .and_then(|v| v.to_str().ok())
            .unwrap_or("");
        if !(mime.starts_with("text/") || mime.starts_with("application/json")) {
            return Err("format".into());
        }
        let mut data = vec![];
        while let Some(bytes) = res.chunk().await.map_err(|_| "network")? {
            if data.len() + bytes.len() > 2 * 1024 * 1024 {
                return Err("size".into());
            }
            data.extend_from_slice(&bytes);
        }
        return Ok((u, String::from_utf8_lossy(&data).to_string()));
    }
    Err("limit".into())
}
pub async fn run(endpoint: &str, query: &str, search: bool) -> Result<Value> {
    let mut u = valid(if search { endpoint } else { query })?;
    if search {
        u.query_pairs_mut()
            .append_pair("q", query)
            .append_pair("format", "json");
    }
    let (url, data) = tokio::time::timeout(Duration::from_secs(25), fetch(u))
        .await
        .map_err(|_| "timeout")??;
    if search {
        let doc: Value = serde_json::from_str(&data).map_err(|_| "format")?;
        let items:Vec<_>=doc["results"].as_array().ok_or("format")?.iter().take(8).filter_map(|item|{
 let link=valid(item["url"].as_str()?).ok()?;
 let shorten=|k:&str|item[k].as_str().unwrap_or("").chars().take(500).collect::<String>();
 Some(json!({"url":link.as_str(),"source":link.host_str(),"title":shorten("title"),"snippet":shorten("content")}))
 }).collect();
        return Ok(json!({"sources":items}));
    }
    let doc = scraper::Html::parse_document(&data);
    let sel = scraper::Selector::parse("title,h1,h2,h3,p,li,td").map_err(|_| "format")?;
    let mut body = String::new();
    for node in doc.select(&sel) {
        for chunk in node.text() {
            body.push_str(chunk);
            body.push(' ')
        }
        if body.len() > 14000 {
            break;
        }
    }
    if body.trim().is_empty() {
        body = data.chars().take(12000).collect()
    }
    Ok(json!({"url":url.as_str(),"text":body.chars().take(12000).collect::<String>()}))
}
#[test]
fn address_filter() {
    for s in [
        "::1",
        "::ffff:127.0.0.1",
        "127.0.0.1",
        "10.1.0.3",
        "169.254.169.254",
        "100.64.0.1",
        "fc00::1",
        "192.168.0.1",
    ] {
        assert!(!public(s.parse().unwrap()))
    }
    assert!(public("1.1.1.1".parse().unwrap()));
    assert!(valid("https://user@host.com").is_err())
}
