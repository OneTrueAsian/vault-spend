//! Always-on timing of opening a profile, for finding where a slow open spends its time.
//!
//! Every open (and lock) of a profile appends one line to `open-timing.log` in the app's data folder
//! (the folder `config.json` lives in, on the system drive, never beside the database or a backup
//! copy). A line holds the command's total, how long the command waited in the command queue before
//! it ran, the process uptime, then each phase's duration in the order it ran, then yes/no and count
//! facts. For the next 30 seconds after an open, every command's own timing is added, and so is any
//! pass of the folder scan that waits for, or holds, the data lock for 100 ms or more.
//!
//! Only phase names, durations, yes/no values and counts are ever written: the API takes nothing
//! else, so no path, profile name or amount can reach the file. The file is cut back to its newest
//! half once it passes 64 KB. Logging never fails or slows an open: write errors are ignored.
//!
//! Phases are recorded through a thread-local timer that `begin` starts. Marks made on a thread with
//! no timer (the auto-lock thread, tests, any other caller of the shared backup code) do nothing.
use std::cell::{Cell, RefCell};
use std::fs::OpenOptions;
use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Mutex, OnceLock};
use std::time::{Duration, Instant};

const LOG_FILENAME: &str = "open-timing.log";
const MAX_LOG_BYTES: u64 = 64 * 1024;
const COMMAND_WINDOW: Duration = Duration::from_secs(30);
const SLOW_LOCK: Duration = Duration::from_millis(100);

struct Config {
    path: PathBuf,
    started: Instant,
}

static CONFIG: OnceLock<Config> = OnceLock::new();
static WRITE: Mutex<()> = Mutex::new(());
/// Milliseconds after `started` until which commands are timed; 0 while no open has finished.
static WINDOW_UNTIL_MS: AtomicU64 = AtomicU64::new(0);

/// Sets where the log goes and starts the uptime clock. Call once, early in startup.
pub fn init(data_dir: &Path) {
    let _ = CONFIG.set(Config {
        path: data_dir.join(LOG_FILENAME),
        started: Instant::now(),
    });
}

struct Active {
    what: &'static str,
    begun: Instant,
    last: Instant,
    queue_wait: Option<Duration>,
    phases: Vec<(&'static str, Duration)>,
    facts: Vec<(&'static str, String)>,
}

thread_local! {
    static ACTIVE: RefCell<Option<Active>> = const { RefCell::new(None) };
    static QUEUE_WAIT: Cell<Option<Duration>> = const { Cell::new(None) };
}

/// Called by the command queue just before it runs a command: how long that command waited.
pub fn set_queue_wait(waited: Duration) {
    QUEUE_WAIT.with(|w| w.set(Some(waited)));
}

/// Ends the timing when dropped, on every path out of the command, including an early error return.
pub struct OpenTimer {
    owns: bool,
}

/// Starts timing a command. A timer already running on this thread is left alone, and the returned
/// one does nothing.
pub fn begin(what: &'static str) -> OpenTimer {
    let owns = ACTIVE.with(|active| {
        let mut active = active.borrow_mut();
        if active.is_some() {
            return false;
        }
        let now = Instant::now();
        *active = Some(Active {
            what,
            begun: now,
            last: now,
            queue_wait: QUEUE_WAIT.with(Cell::get),
            phases: Vec::new(),
            facts: Vec::new(),
        });
        true
    });
    OpenTimer { owns }
}

impl Drop for OpenTimer {
    fn drop(&mut self) {
        if !self.owns {
            return;
        }
        let Some(active) = ACTIVE.with(|a| a.borrow_mut().take()) else { return };
        let Some(config) = CONFIG.get() else { return };
        let line = format_open_line(
            &stamp(),
            active.what,
            active.begun.elapsed(),
            active.queue_wait,
            config.started.elapsed(),
            &active.phases,
            &active.facts,
        );
        append_bounded(&config.path, &line, MAX_LOG_BYTES);
        let until = config.started.elapsed() + COMMAND_WINDOW;
        WINDOW_UNTIL_MS.store(until.as_millis() as u64, Ordering::Relaxed);
    }
}

/// Ends the phase that began at the previous mark (or at `begin`) and names it.
pub fn mark(name: &'static str) {
    ACTIVE.with(|active| {
        if let Some(active) = active.borrow_mut().as_mut() {
            let now = Instant::now();
            active.phases.push((name, now.duration_since(active.last)));
            active.last = now;
        }
    });
}

pub fn note_bool(key: &'static str, value: bool) {
    note(key, value.to_string());
}

pub fn note_count(key: &'static str, value: u64) {
    note(key, value.to_string());
}

fn note(key: &'static str, value: String) {
    ACTIVE.with(|active| {
        if let Some(active) = active.borrow_mut().as_mut() {
            active.facts.push((key, value));
        }
    });
}

/// Whether commands are being timed: for 30 seconds after an open finished.
pub fn command_window_active() -> bool {
    let Some(config) = CONFIG.get() else { return false };
    let until = WINDOW_UNTIL_MS.load(Ordering::Relaxed);
    until != 0 && (config.started.elapsed().as_millis() as u64) < until
}

/// One command's own run time, inside the window that follows an open.
pub fn record_command(command: &str, ran_for: Duration) {
    let Some(config) = CONFIG.get() else { return };
    let line = format_command_line(&stamp(), command, QUEUE_WAIT.with(Cell::get), ran_for);
    append_bounded(&config.path, &line, MAX_LOG_BYTES);
}

/// A pass of a background thread that waited for or held the data lock for a noticeable time.
pub fn record_lock_use(who: &'static str, waited: Duration, held: Duration) {
    if waited < SLOW_LOCK && held < SLOW_LOCK {
        return;
    }
    let Some(config) = CONFIG.get() else { return };
    let line = format_lock_line(&stamp(), who, waited, held);
    append_bounded(&config.path, &line, MAX_LOG_BYTES);
}

/// Work that an open handed to a background thread, once it has finished.
pub fn record_background(what: &'static str, took: Duration, worked: bool) {
    let Some(config) = CONFIG.get() else { return };
    let line = format_background_line(&stamp(), what, took, worked);
    append_bounded(&config.path, &line, MAX_LOG_BYTES);
}

fn format_background_line(stamp: &str, what: &str, took: Duration, worked: bool) -> String {
    format!("{stamp} bg {what} took={}ms ok={worked}\n", ms(took))
}

fn stamp() -> String {
    chrono::Local::now().format("%Y-%m-%d %H:%M:%S").to_string()
}

fn ms(d: Duration) -> String {
    format!("{:.1}", d.as_secs_f64() * 1000.0)
}

fn format_open_line(
    stamp: &str,
    what: &str,
    total: Duration,
    queue_wait: Option<Duration>,
    uptime: Duration,
    phases: &[(&str, Duration)],
    facts: &[(&str, String)],
) -> String {
    let phases: Vec<String> = phases.iter().map(|(name, took)| format!("{name}={}", ms(*took))).collect();
    let facts: Vec<String> = facts.iter().map(|(key, value)| format!("{key}={value}")).collect();
    let queue_wait = queue_wait.map_or("?".to_string(), |w| format!("{}ms", ms(w)));
    format!(
        "{stamp} open {what} total={}ms queue_wait={queue_wait} uptime={:.1}s | {} | {}\n",
        ms(total),
        uptime.as_secs_f64(),
        if phases.is_empty() { "-".to_string() } else { phases.join(" ") },
        if facts.is_empty() { "-".to_string() } else { facts.join(" ") }
    )
}

fn format_command_line(stamp: &str, command: &str, queue_wait: Option<Duration>, ran_for: Duration) -> String {
    let queue_wait = queue_wait.map_or("?".to_string(), |w| format!("{}ms", ms(w)));
    format!("{stamp} cmd {command} queue_wait={queue_wait} ms={}\n", ms(ran_for))
}

fn format_lock_line(stamp: &str, who: &str, waited: Duration, held: Duration) -> String {
    format!("{stamp} lock {who} waited={}ms held={}ms\n", ms(waited), ms(held))
}

/// Appends `line`, then cuts the file back to its newest half if it is over `max_bytes`.
fn append_bounded(path: &Path, line: &str, max_bytes: u64) {
    let _guard = WRITE.lock().unwrap_or_else(|e| e.into_inner());
    if let Ok(mut file) = OpenOptions::new().create(true).append(true).open(path) {
        let _ = file.write_all(line.as_bytes());
    }
    let too_big = std::fs::metadata(path).is_ok_and(|m| m.len() > max_bytes);
    if !too_big {
        return;
    }
    if let Ok(bytes) = std::fs::read(path) {
        let from = bytes.len().saturating_sub((max_bytes / 2) as usize);
        // Start on the next whole line, so the file never begins part way through one.
        let start = bytes[from..].iter().position(|&b| b == b'\n').map_or(from, |i| from + i + 1);
        let _ = std::fs::write(path, &bytes[start..]);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn d(millis: u64) -> Duration {
        Duration::from_millis(millis)
    }

    fn test_log() -> PathBuf {
        static DIR: OnceLock<PathBuf> = OnceLock::new();
        let dir = DIR.get_or_init(|| {
            let dir = std::env::temp_dir().join(format!("vaultspend-open-timing-{}", std::process::id()));
            let _ = std::fs::remove_dir_all(&dir);
            std::fs::create_dir_all(&dir).unwrap();
            init(&dir);
            dir
        });
        dir.join(LOG_FILENAME)
    }

    fn lines_with(path: &Path, needle: &str) -> Vec<String> {
        std::fs::read_to_string(path)
            .unwrap_or_default()
            .lines()
            .filter(|l| l.contains(needle))
            .map(str::to_string)
            .collect()
    }

    #[test]
    fn an_open_line_holds_totals_phases_and_facts() {
        let line = format_open_line(
            "2026-11-27 14:10:44",
            "select_profile",
            d(5123),
            Some(d(2)),
            Duration::from_millis(3200),
            &[("open_database", d(40)), ("mirror_copy", d(4800))],
            &[("backup_due", "true".to_string()), ("backup_attempts", "1".to_string())],
        );
        assert_eq!(
            line,
            "2026-11-27 14:10:44 open select_profile total=5123.0ms queue_wait=2.0ms uptime=3.2s | open_database=40.0 mirror_copy=4800.0 | backup_due=true backup_attempts=1\n"
        );
    }

    #[test]
    fn a_missing_queue_wait_is_written_as_unknown() {
        let line = format_open_line("t", "lock_profile", d(10), None, d(1000), &[], &[]);
        assert_eq!(line, "t open lock_profile total=10.0ms queue_wait=? uptime=1.0s | - | -\n");
    }

    #[test]
    fn command_and_lock_lines_are_one_line_each() {
        assert_eq!(
            format_command_line("t", "list_transactions", Some(d(3)), d(95)),
            "t cmd list_transactions queue_wait=3.0ms ms=95.0\n"
        );
        assert_eq!(
            format_lock_line("t", "folder_scan", d(250), d(40)),
            "t lock folder_scan waited=250.0ms held=40.0ms\n"
        );
    }

    #[test]
    fn marks_and_notes_do_nothing_without_a_timer() {
        mark("orphan_phase");
        note_bool("orphan_fact", true);
        note_count("orphan_count", 7);
        let log = test_log();
        assert!(lines_with(&log, "orphan").is_empty());
    }

    #[test]
    fn a_timer_writes_one_line_when_it_is_dropped_even_on_an_early_return() {
        let log = test_log();
        fn command() -> Result<(), String> {
            let _timer = begin("test_early_return");
            mark("first_step");
            note_bool("flag", false);
            Err("the command failed part way".into())
        }
        assert!(command().is_err());
        let lines = lines_with(&log, "test_early_return");
        assert_eq!(lines.len(), 1);
        assert!(lines[0].contains("| first_step="), "{}", lines[0]);
        assert!(lines[0].ends_with("| flag=false"), "{}", lines[0]);
    }

    #[test]
    fn a_timer_started_inside_another_leaves_the_outer_one_alone() {
        let log = test_log();
        {
            let _outer = begin("test_outer");
            {
                let _inner = begin("test_inner");
                mark("inner_step");
            }
            mark("outer_step");
        }
        assert!(lines_with(&log, "test_inner").is_empty());
        let outer = lines_with(&log, "test_outer");
        assert_eq!(outer.len(), 1);
        assert!(outer[0].contains("inner_step=") && outer[0].contains("outer_step="), "{}", outer[0]);
    }

    #[test]
    fn the_queue_wait_is_reported_and_commands_are_timed_for_a_while_after_an_open() {
        let log = test_log();
        set_queue_wait(d(7));
        drop(begin("test_queue_wait"));
        let line = &lines_with(&log, "test_queue_wait")[0];
        assert!(line.contains("queue_wait=7.0ms"), "{line}");
        assert!(command_window_active(), "an open that just finished starts the 30 second window");
        record_command("test_command_after_open", d(12));
        assert_eq!(lines_with(&log, "test_command_after_open").len(), 1);
    }

    #[test]
    fn a_background_line_names_the_work_how_long_it_took_and_whether_it_worked() {
        assert_eq!(
            format_background_line("t", "backup_second_copy", d(4915), true),
            "t bg backup_second_copy took=4915.0ms ok=true\n"
        );
        let log = test_log();
        record_background("test_background_work", d(12), false);
        let lines = lines_with(&log, "test_background_work");
        assert_eq!(lines.len(), 1);
        assert!(lines[0].ends_with("took=12.0ms ok=false"), "{}", lines[0]);
    }

    #[test]
    fn a_lock_use_under_the_threshold_is_not_written() {
        let log = test_log();
        record_lock_use("test_quick_lock", d(5), d(20));
        record_lock_use("test_slow_lock", d(5), d(450));
        assert!(lines_with(&log, "test_quick_lock").is_empty());
        assert_eq!(lines_with(&log, "test_slow_lock").len(), 1);
    }

    #[test]
    fn the_log_is_cut_back_to_its_newest_lines_when_it_grows_too_big() {
        let dir = std::env::temp_dir().join(format!("vaultspend-open-timing-size-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        let path = dir.join("log.txt");
        for i in 0..400 {
            append_bounded(&path, &format!("line number {i:04} with some padding to take up room\n"), 4096);
        }
        let text = std::fs::read_to_string(&path).unwrap();
        assert!(text.len() <= 4096 + 80, "the file kept {} bytes", text.len());
        assert!(
            text.ends_with("line number 0399 with some padding to take up room\n"),
            "the newest line must survive"
        );
        assert!(text.starts_with("line number "), "the cut must fall on a line boundary");
        assert!(!text.contains("line number 0000"), "the oldest lines are the ones dropped");
        let _ = std::fs::remove_dir_all(&dir);
    }
}
