use std::{
    fs::{DirBuilder, File, OpenOptions},
    io::{BufRead, BufReader, Read, Write},
    os::unix::fs::{DirBuilderExt, OpenOptionsExt, PermissionsExt},
    path::{Path, PathBuf},
    process::{Child, Command, Stdio},
    sync::{
        Arc, Condvar, Mutex,
        mpsc::{Receiver, RecvTimeoutError, SyncSender, TrySendError, sync_channel},
    },
    time::{Duration, Instant},
};

use serde::{Deserialize, Serialize};
use serde_json::Value;

const MAX_FRAME: u64 = 8 * 1024 * 1024;
const MAX_REQUEST: usize = 1024 * 1024 + 1024;
const STARTUP_GRACE: Duration = Duration::from_secs(45);
const REPLY_DEADLINE: Duration = Duration::from_secs(10);
const STARTUP_TIMEOUT: &str =
    "The desktop engine did not start within 45 seconds. Quit and reopen Pudly.";
const REPLY_TIMEOUT: &str =
    "The desktop engine did not reply in time. Reopen Pudly to check saved changes.";
const PROTOCOL_ERROR: &str = "The desktop engine sent an invalid response. Quit and reopen Pudly.";
const ENGINE_UNAVAILABLE: &str = "The desktop engine is unavailable. Quit and reopen Pudly.";

#[derive(Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
pub struct Request {
    version: u8,
    id: String,
    method: Method,
    path: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    body: Option<Value>,
}

#[derive(Deserialize, Serialize)]
#[serde(rename_all = "UPPERCASE")]
enum Method {
    Get,
    Post,
    Delete,
}

impl Request {
    fn frame(&self) -> Result<Vec<u8>, String> {
        let valid_id = self.id.len() == 36
            && self.id.bytes().enumerate().all(|(index, byte)| {
                if matches!(index, 8 | 13 | 18 | 23) {
                    byte == b'-'
                } else {
                    byte.is_ascii_hexdigit()
                }
            });
        if !valid_id
            || self.version != 1
            || self.path.len() > 256
            || !self.path.starts_with('/')
            || matches!(self.method, Method::Post) != self.body.is_some()
        {
            return Err("The desktop request is invalid.".into());
        }
        let mut frame = serde_json::to_vec(self).map_err(|_| "The desktop request is invalid.")?;
        frame.push(b'\n');
        if frame.len() > MAX_REQUEST {
            return Err("The desktop request exceeds the size limit.".into());
        }
        Ok(frame)
    }
}

struct Pending {
    id: String,
    path: String,
    frame: Vec<u8>,
    reply: SyncSender<Result<Value, String>>,
}

#[derive(Default)]
struct Process {
    stopped: bool,
    child: Option<Child>,
}

type SharedProcess = Arc<Mutex<Process>>;

#[derive(Clone, Copy)]
enum Startup {
    Starting,
    Ready,
    Failed(&'static str),
}

struct Readiness {
    started_at: Instant,
    state: Mutex<Startup>,
    changed: Condvar,
}

impl Readiness {
    fn time_left(&self) -> Duration {
        STARTUP_GRACE.saturating_sub(self.started_at.elapsed())
    }

    fn wait(&self) -> Result<(), &'static str> {
        let state = self.state.lock().map_err(|_| ENGINE_UNAVAILABLE)?;
        let (mut state, _) = self
            .changed
            .wait_timeout_while(state, self.time_left(), |state| {
                matches!(*state, Startup::Starting)
            })
            .map_err(|_| ENGINE_UNAVAILABLE)?;
        match *state {
            Startup::Ready => Ok(()),
            Startup::Failed(error) => Err(error),
            Startup::Starting => {
                *state = Startup::Failed(STARTUP_TIMEOUT);
                self.changed.notify_all();
                Err(STARTUP_TIMEOUT)
            }
        }
    }

    fn publish_ready(&self) -> Result<(), &'static str> {
        let mut state = self.state.lock().map_err(|_| ENGINE_UNAVAILABLE)?;
        if let Startup::Failed(error) = *state {
            return Err(error);
        }
        if self.time_left().is_zero() {
            return Err(STARTUP_TIMEOUT);
        }
        *state = Startup::Ready;
        self.changed.notify_all();
        Ok(())
    }

    fn fail(&self, error: &'static str) {
        if let Ok(mut state) = self.state.lock() {
            if !matches!(*state, Startup::Failed(_)) {
                *state = Startup::Failed(error);
                self.changed.notify_all();
            }
        }
    }
}

pub struct Engine {
    pending: SyncSender<Pending>,
    process: SharedProcess,
    readiness: Arc<Readiness>,
}

impl Engine {
    pub fn spawn(
        resources: PathBuf,
        data: PathBuf,
        started_at: Instant,
        measure: bool,
    ) -> Arc<Self> {
        // The worker serializes calls. One in flight plus fifteen waiting.
        let (pending, requests) = sync_channel(15);
        let process = SharedProcess::default();
        let worker_process = Arc::clone(&process);
        let readiness = Arc::new(Readiness {
            started_at,
            state: Mutex::new(Startup::Starting),
            changed: Condvar::new(),
        });
        let worker_readiness = Arc::clone(&readiness);
        std::thread::spawn(move || {
            let result = run(
                &worker_process,
                &resources,
                &data,
                requests,
                &worker_readiness,
                measure,
            );
            if let Err(error) = result {
                eprintln!("Pudly desktop prototype engine stopped. {error}");
            }
            worker_readiness.fail(result.err().unwrap_or(ENGINE_UNAVAILABLE));
            stop(&worker_process);
        });
        Arc::new(Self {
            pending,
            process,
            readiness,
        })
    }

    pub fn request(&self, request: Request) -> Result<Value, String> {
        let frame = request.frame()?;
        let (reply, response) = sync_channel(1);
        self.pending
            .try_send(Pending {
                id: request.id,
                path: request.path,
                frame,
                reply,
            })
            .map_err(|error| match error {
                TrySendError::Full(_) => "The desktop engine is busy. Try again.",
                TrySendError::Disconnected(_) => ENGINE_UNAVAILABLE,
            })?;
        self.readiness.wait()?;
        match response.recv_timeout(REPLY_DEADLINE) {
            Ok(result) => result,
            Err(RecvTimeoutError::Disconnected) => Err(ENGINE_UNAVAILABLE.into()),
            Err(RecvTimeoutError::Timeout) => {
                self.readiness.fail(REPLY_TIMEOUT);
                stop(&self.process);
                Err(REPLY_TIMEOUT.into())
            }
        }
    }

    pub fn stop(&self) {
        self.readiness.fail(ENGINE_UNAVAILABLE);
        stop(&self.process);
    }
}

fn stop(process: &SharedProcess) {
    if let Ok(mut process) = process.lock() {
        process.stopped = true;
        if let Some(mut child) = process.child.take() {
            let _ = child.kill();
            let _ = child.wait();
        }
    }
}

fn lock_store(data: &Path) -> Result<File, &'static str> {
    DirBuilder::new()
        .recursive(true)
        .mode(0o700)
        .create(data)
        .map_err(|_| ENGINE_UNAVAILABLE)?;
    if !data
        .symlink_metadata()
        .map_err(|_| ENGINE_UNAVAILABLE)?
        .is_dir()
    {
        return Err(ENGINE_UNAVAILABLE);
    }
    std::fs::set_permissions(data, std::fs::Permissions::from_mode(0o700))
        .map_err(|_| ENGINE_UNAVAILABLE)?;
    let lock = OpenOptions::new()
        .write(true)
        .create(true)
        .truncate(false)
        .mode(0o600)
        .open(data.join("prototype.lock"))
        .map_err(|_| ENGINE_UNAVAILABLE)?;
    lock.try_lock()
        .map_err(|_| "Another Pudly desktop prototype is using this store.")?;
    Ok(lock)
}

fn run(
    process: &SharedProcess,
    resources: &Path,
    data: &Path,
    requests: Receiver<Pending>,
    readiness: &Readiness,
    measure: bool,
) -> Result<(), &'static str> {
    let _store_lock = lock_store(data)?;
    let (mut input, output) = {
        let mut process = process.lock().map_err(|_| ENGINE_UNAVAILABLE)?;
        if process.stopped {
            return Err(ENGINE_UNAVAILABLE);
        }
        let child = Command::new(resources.join("node"))
            .arg(resources.join("engine.mjs"))
            .arg(data.join("projects"))
            .current_dir(data)
            .env_clear()
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::null())
            .spawn()
            .map_err(|_| ENGINE_UNAVAILABLE)?;
        let child = process.child.insert(child);
        (
            child.stdin.take().ok_or(ENGINE_UNAVAILABLE)?,
            child.stdout.take().ok_or(ENGINE_UNAVAILABLE)?,
        )
    };
    let (frames, replies) = sync_channel(1);
    std::thread::spawn(move || {
        let mut output = BufReader::new(output);
        loop {
            let mut frame = Vec::new();
            if output
                .by_ref()
                .take(MAX_FRAME)
                .read_until(b'\n', &mut frame)
                .is_err()
                || !frame.ends_with(b"\n")
            {
                return;
            }
            if frames.send(frame).is_err() {
                return;
            }
        }
    });

    let frame = replies
        .recv_timeout(readiness.time_left())
        .map_err(|error| match error {
            RecvTimeoutError::Timeout => STARTUP_TIMEOUT,
            RecvTimeoutError::Disconnected => ENGINE_UNAVAILABLE,
        })?;
    let ready: Value = serde_json::from_slice(&frame).map_err(|_| PROTOCOL_ERROR)?;
    if ready != serde_json::json!({"version": 1, "ready": true}) {
        return Err(PROTOCOL_ERROR);
    }
    readiness.publish_ready()?;
    if measure {
        eprintln!(
            "Pudly prototype engine_ready_ms={}",
            readiness.started_at.elapsed().as_millis()
        );
    }
    let mut capabilities_loaded = false;
    let mut project_loaded = false;
    while let Ok(request) = requests.recv() {
        readiness.wait()?;
        let result = (|| {
            input
                .write_all(&request.frame)
                .map_err(|_| ENGINE_UNAVAILABLE)?;
            let frame = replies
                .recv_timeout(REPLY_DEADLINE)
                .map_err(|error| match error {
                    RecvTimeoutError::Timeout => REPLY_TIMEOUT,
                    RecvTimeoutError::Disconnected => ENGINE_UNAVAILABLE,
                })?;
            let response: Value = serde_json::from_slice(&frame).map_err(|_| PROTOCOL_ERROR)?;
            let status = response
                .get("status")
                .and_then(Value::as_u64)
                .ok_or(PROTOCOL_ERROR)?;
            if response.get("version").and_then(Value::as_u64) != Some(1)
                || response.get("id").and_then(Value::as_str) != Some(request.id.as_str())
                || response.get("body").is_none()
                || !(200..=599).contains(&status)
            {
                return Err(PROTOCOL_ERROR);
            }
            Ok((response, status))
        })();
        match result {
            Ok((response, status)) => {
                if measure && !(capabilities_loaded && project_loaded) && status == 200 {
                    capabilities_loaded |= request.path == "/capabilities";
                    project_loaded |= request.path == "/project";
                    if capabilities_loaded && project_loaded {
                        eprintln!(
                            "Pudly prototype editor_data_ready_ms={}",
                            readiness.started_at.elapsed().as_millis()
                        );
                    }
                }
                let _ = request.reply.send(Ok(response));
            }
            Err(error) => {
                let _ = request.reply.send(Err(error.into()));
                return Err(error);
            }
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn readiness(started_at: Instant) -> Readiness {
        Readiness {
            started_at,
            state: Mutex::new(Startup::Starting),
            changed: Condvar::new(),
        }
    }

    #[test]
    fn a_late_handshake_cannot_activate_failed_startup() {
        let readiness = readiness(Instant::now() - STARTUP_GRACE);
        assert_eq!(readiness.wait(), Err(STARTUP_TIMEOUT));
        assert_eq!(readiness.publish_ready(), Err(STARTUP_TIMEOUT));
        assert_eq!(readiness.wait(), Err(STARTUP_TIMEOUT));
    }

    #[test]
    fn startup_waiters_receive_a_closed_engine_before_ready() {
        let readiness = readiness(Instant::now());
        readiness.fail(ENGINE_UNAVAILABLE);
        assert_eq!(readiness.wait(), Err(ENGINE_UNAVAILABLE));
        assert_eq!(readiness.publish_ready(), Err(ENGINE_UNAVAILABLE));
    }
}
