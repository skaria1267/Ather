// One private pipe and Job per (chat, HTTPS origin). No CDP port, HTTP server
// or user-supplied profile path. Only one pending command per chat.
use super::*;
use std::{
    collections::HashMap,
    io::{BufRead, BufReader},
    process::{Child, ChildStdin},
    sync::{mpsc, LazyLock, Mutex},
};

type Key = (String, String);
struct Session {
    job: Option<Job>,
    child: Child,
    stdin: ChildStdin,
    replies: mpsc::Receiver<Value>,
    temp: tempfile::TempDir,
    config: String,
    generation: u64,
    busy: bool,
    touched: Instant,
}
impl Drop for Session {
    fn drop(&mut self) {
        // Close the job before dropping the private profile directory.
        drop(self.job.take());
        let _ = self.child.wait();
    }
}
static SESSIONS: LazyLock<Mutex<HashMap<Key, Session>>> = LazyLock::new(Default::default);
static NEXT: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(1);
fn sessions() -> Result<std::sync::MutexGuard<'static, HashMap<Key, Session>>> {
    let mut pool = SESSIONS.lock().map_err(|_| "storage")?;
    pool.retain(|_, v| v.busy || matches!(v.child.try_wait(), Ok(None)));
    Ok(pool)
}

#[tauri::command]
pub fn browser_sessions(thread: String) -> Result<Vec<String>> {
    let pool = sessions()?;
    let mut sites: Vec<_> = pool
        .iter()
        .filter(|((id, _), _)| id == &thread)
        .map(|((_, origin), s)| (s.touched, origin.clone()))
        .collect();
    sites.sort_by_key(|s| std::cmp::Reverse(s.0));
    Ok(sites.into_iter().map(|(_, site)| site).collect())
}
#[tauri::command]
pub fn close_browser(thread: Option<String>) -> Result<()> {
    sessions()?.retain(|(id, _), _| thread.as_ref().is_some_and(|t| t != id));
    Ok(())
}

fn launch(base: &Path, mut cmd: Command, config: String) -> Result<Session> {
    if !std::fs::read_to_string(base.join("reader.cjs"))
        .map_err(|_| "browser_missing")?
        .contains("\"--chat\"")
    {
        return Err("browser_legacy".into());
    }
    let temp = tempfile::tempdir().map_err(|_| "storage")?;
    cmd.arg("--chat");
    child_env(base, &mut cmd)?;
    let mut child = cmd
        .stderr(Stdio::null())
        .spawn()
        .map_err(|_| "browser_launch")?;
    let job = attach(&child).map_err(|e| {
        let _ = child.kill();
        e
    })?;
    let stdin = child.stdin.take().ok_or("browser_component")?;
    let stdout = child.stdout.take().ok_or("browser_component")?;
    let (tx, replies) = mpsc::sync_channel(1);
    std::thread::spawn(move || {
        for line in BufReader::new(stdout)
            .lines()
            .map_while(std::result::Result::ok)
        {
            if line.len() > 131072 {
                break;
            }
            let Ok(reply) = serde_json::from_str::<Value>(&line) else {
                break;
            };
            if tx.send(reply).is_err() {
                break;
            }
        }
    });
    Ok(Session {
        job: Some(job),
        child,
        stdin,
        replies,
        temp,
        config,
        generation: 0,
        busy: false,
        touched: Instant::now(),
    })
}

// Cancellation drops the pending operation and its entire browser Job.
// A late reply can never be consumed by the next request.
struct Lease(Key, u64);
impl Drop for Lease {
    fn drop(&mut self) {
        if let Ok(mut pool) = SESSIONS.lock() {
            if pool
                .get(&self.0)
                .is_some_and(|s| s.generation == self.1 && s.busy)
            {
                pool.remove(&self.0);
            }
        }
    }
}

pub(super) async fn request(
    thread: &str,
    origin: &str,
    base: &Path,
    cmd: Command,
    mut data: Value,
    seconds: u64,
) -> Result<Value> {
    if thread.is_empty() || unsafe { windows_sys::Win32::UI::Shell::IsUserAnAdmin() } != 0 {
        return Err("admin".into());
    }
    let key = (thread.to_owned(), origin.to_owned());
    let config = json!([data["channel"], data["exe"]]).to_string();
    let generation = NEXT.fetch_add(1, std::sync::atomic::Ordering::Relaxed);
    {
        let mut pool = sessions()?;
        if pool.iter().any(|((id, _), v)| id == thread && v.busy) {
            return Err("browser_busy".into());
        }
        if pool.get(&key).is_some_and(|s| s.config != config) {
            return Err("browser_busy".into());
        }
        if !pool.contains_key(&key) {
            if data["current"] == true {
                return Err("browser_closed".into());
            }
            if pool.len() >= 8 {
                return Err("browser_busy".into());
            }
            pool.insert(key.clone(), launch(base, cmd, config.clone())?);
        }
        let state = pool.get_mut(&key).ok_or("browser_closed")?;
        let profile = if data["persist"] == true {
            PathBuf::from(std::env::var_os("LOCALAPPDATA").ok_or("storage")?)
                .join("com.skaria1267.aether")
                .join("sessions-web")
                .join(files::hash(thread.as_bytes()))
                .join(files::hash(config.as_bytes()))
                .join(files::hash(origin.as_bytes()))
        } else {
            state.temp.path().join("profile")
        };
        state.generation = generation;
        state.busy = true;
        state.touched = Instant::now();
        data["profile"] = json!(profile);
        if writeln!(state.stdin, "{data}").is_err() {
            pool.remove(&key);
            return Err("browser_closed".into());
        }
    }
    let lease = Lease(key, generation);
    let started = Instant::now();
    loop {
        {
            let mut pool = sessions()?;
            let state = pool
                .get_mut(&lease.0)
                .filter(|s| s.generation == generation)
                .ok_or("browser_closed")?;
            match state.replies.try_recv() {
                Ok(reply) => {
                    if reply["exit"] == 0
                        || reply["exit"] == 2
                        || matches!(
                            browser_failure(&reply).as_str(),
                            "browser_sensitive"
                                | "browser_locator"
                                | "browser_http"
                                | "browser_capture"
                                | "browser_redirect"
                                | "browser_timeout"
                                | "browser_page"
                        )
                    {
                        state.busy = false;
                    }
                    return Ok(reply);
                }
                Err(mpsc::TryRecvError::Disconnected) => return Err("browser_closed".into()),
                Err(mpsc::TryRecvError::Empty) => {}
            }
        }
        if started.elapsed() >= Duration::from_secs(seconds) {
            return Err("browser_timeout".into());
        }
        tokio::time::sleep(Duration::from_millis(80)).await;
    }
}
