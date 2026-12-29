//! File access for the launcher's TypeScript core.
//!
//! The core never touches a path: it gets text and bytes. These commands are the whole bridge:
//! - reading is read-only and allowed only for the program's own files (config folder, maps, bestiary, an old Pulse's
//!   config.json), the game's Chat.log (or the log chosen in the settings) and .wav alert sounds (see `may_read`);
//! - writing is allowed only inside the launcher's own config folder (config.json and its backups), so the game
//!   folder and game files can never be changed through the launcher.
//!
//! A missing file is reported as an error text that starts with `ENOENT`, as the core's reader expects.

use std::fs::{self, File};
use std::io::{ErrorKind, Read, Seek, SeekFrom};
use std::path::{Path, PathBuf};

use tauri::ipc::Response;
use tauri::{AppHandle, Emitter, Manager};

const MAX_READ: u64 = 64 * 1024 * 1024; // one request never asks for more than 64 MiB

fn io_error(path: &str, error: std::io::Error) -> String {
    if error.kind() == ErrorKind::NotFound {
        format!("ENOENT: {path}")
    } else {
        format!("{:?}: {path}: {error}", error.kind())
    }
}

/// The folder of the launcher's own files: `PULSE_CONFIG_DIR` (development) or the app config folder.
fn config_dir(app: &AppHandle) -> Result<PathBuf, String> {
    if let Ok(dir) = std::env::var("PULSE_CONFIG_DIR") {
        return Ok(PathBuf::from(dir));
    }
    app.path().app_config_dir().map_err(|e| e.to_string())
}

#[tauri::command]
fn config_path(app: AppHandle) -> Result<String, String> {
    Ok(config_dir(&app)?.join("config.json").to_string_lossy().into_owned())
}

/// The client process of the game: bin32 and bin64 clients have the same name.
const GAME_PROCESSES: [&str; 1] = ["aion.bin"];

/// Is a game client among the processes (name, thread count)? A client without threads has exited: something still
/// holds its process (seen for days after the game was closed), so it does not count.
fn has_game(processes: &[(String, u32)]) -> bool {
    processes.iter().any(|(name, threads)| *threads > 0 && GAME_PROCESSES.contains(&name.to_lowercase().as_str()))
}

/// Names and thread counts of the running processes, from the ToolHelp snapshot (no console window, no rights on the
/// processes); None when the list cannot be read.
#[cfg(windows)]
fn process_names() -> Option<Vec<(String, u32)>> {
    #[repr(C)]
    struct ProcessEntry {
        size: u32,
        usage: u32,
        process_id: u32,
        default_heap_id: usize,
        module_id: u32,
        threads: u32,
        parent_process_id: u32,
        priority: i32,
        flags: u32,
        exe_file: [u16; 260],
    }
    #[link(name = "kernel32")]
    unsafe extern "system" {
        fn CreateToolhelp32Snapshot(flags: u32, process_id: u32) -> isize;
        fn Process32FirstW(snapshot: isize, entry: *mut ProcessEntry) -> i32;
        fn Process32NextW(snapshot: isize, entry: *mut ProcessEntry) -> i32;
        fn CloseHandle(handle: isize) -> i32;
    }
    const SNAPSHOT_PROCESSES: u32 = 0x2;
    unsafe {
        let snapshot = CreateToolhelp32Snapshot(SNAPSHOT_PROCESSES, 0);
        if snapshot == 0 || snapshot == -1 {
            return None;
        }
        let mut entry: ProcessEntry = std::mem::zeroed();
        entry.size = std::mem::size_of::<ProcessEntry>() as u32;
        let mut names = Vec::new();
        let mut ok = Process32FirstW(snapshot, &mut entry);
        while ok != 0 {
            let len = entry.exe_file.iter().position(|&c| c == 0).unwrap_or(entry.exe_file.len());
            names.push((String::from_utf16_lossy(&entry.exe_file[..len]), entry.threads));
            ok = Process32NextW(snapshot, &mut entry);
        }
        CloseHandle(snapshot);
        Some(names)
    }
}

#[cfg(not(windows))]
fn process_names() -> Option<Vec<(String, u32)>> {
    None
}

/// Is the game running? None when the process list is unavailable (the caller then must not stop anything).
#[tauri::command]
async fn game_running() -> Option<bool> {
    off_main(|| Ok(process_names().map(|names| has_game(&names)))).await.ok().flatten()
}

/// Where an old Pulse may keep its settings: config.json in the launcher's folder and in up to five folders above
/// it (Pulse.exe keeps config.json next to itself; a development build of the launcher sits deep inside the
/// project). Only files that exist, nearest first; the caller checks that they are Pulse settings.
#[tauri::command]
fn pulse_config_candidates() -> Vec<String> {
    let Ok(exe) = std::env::current_exe() else { return Vec::new() };
    exe.ancestors()
        .skip(1)
        .take(6)
        .map(|dir| dir.join("config.json"))
        .filter(|path| path.is_file())
        .map(|path| path.to_string_lossy().into_owned())
        .collect()
}

/// File work off the main thread: a synchronous command runs on the window's thread and freezes the screens while the
/// disk answers (the chat log is read several times a second).
async fn off_main<T: Send + 'static>(work: impl FnOnce() -> Result<T, String> + Send + 'static) -> Result<T, String> {
    tauri::async_runtime::spawn_blocking(work).await.map_err(|e| e.to_string())?
}

/// A plain path on a local disk: a drive letter, the root, then names only. No «..» or «.», no «:» in a name (an NTFS
/// stream), no \\server share or \\?\ path (a share would send the user's Windows login to that server).
fn plain_local(path: &Path) -> bool {
    use std::path::{Component, Prefix};
    let mut parts = path.components();
    let disk = matches!(parts.next(), Some(Component::Prefix(p)) if matches!(p.kind(), Prefix::Disk(_)));
    disk && matches!(parts.next(), Some(Component::RootDir))
        && parts.all(|c| matches!(c, Component::Normal(name) if !name.to_string_lossy().contains(':')))
}

/// The names of a path in lower case, for comparing Windows paths.
fn lowered(path: &Path) -> Vec<String> {
    path.components().map(|c| c.as_os_str().to_string_lossy().to_lowercase()).collect()
}

/// Is `path` inside `dir` (at any depth)? Letter case does not count, as on Windows.
fn under(dir: &Path, path: &Path) -> bool {
    let (dir, path) = (lowered(dir), lowered(path));
    path.len() > dir.len() && path.starts_with(&dir)
}

/// A file the watching needs wherever the user keeps it: the game's Chat.log and the .wav alert sounds.
fn needed_name(path: &Path) -> bool {
    let name = path.file_name().map(|n| n.to_string_lossy().to_lowercase()).unwrap_or_default();
    name == "chat.log" || (name.len() > 4 && name.ends_with(".wav"))
}

/// The chat log config.json points at, when it has another name than Chat.log (the alert sounds are .wav files and
/// pass `needed_name`).
fn configured_files(app: &AppHandle) -> Vec<PathBuf> {
    let Ok(dir) = config_dir(app) else { return Vec::new() };
    let Ok(bytes) = fs::read(dir.join("config.json")) else { return Vec::new() };
    let Ok(config) = serde_json::from_slice::<serde_json::Value>(&bytes) else { return Vec::new() };
    config_names(&config)
}

/// The screens write config.json themselves, so a path in it opens only what looks like a chat log: «chat» in the
/// name and .log or .txt. Any other file of the computer stays closed.
fn config_names(config: &serde_json::Value) -> Vec<PathBuf> {
    let chat_log = |path: &PathBuf| {
        let name = path.file_name().map(|n| n.to_string_lossy().to_lowercase()).unwrap_or_default();
        name.contains("chat") && (name.ends_with(".log") || name.ends_with(".txt"))
    };
    config.get("chat_log").and_then(|v| v.as_str()).map(PathBuf::from).filter(chat_log).into_iter().collect()
}

/// May the screens read this file? Only the program's own files (config folder, maps, bestiary), an old Pulse's
/// config.json (`pulse_config_candidates`), the chat log and the alert sounds; nothing else on the computer.
fn may_read(app: &AppHandle, path: &str) -> bool {
    let path = Path::new(path);
    if !plain_local(path) {
        return false;
    }
    if needed_name(path) {
        return true;
    }
    let roots = config_dir(app).ok().into_iter().chain(maps_dir().map(PathBuf::from)).chain(bestiary_dir().map(PathBuf::from));
    if roots.into_iter().any(|dir| under(&dir, path)) {
        return true;
    }
    let same = |other: &Path| lowered(other) == lowered(path);
    pulse_config_candidates().iter().any(|c| same(Path::new(c))) || configured_files(app).iter().any(|f| same(f))
}

fn read_check(app: &AppHandle, path: &str) -> Result<(), String> {
    if may_read(app, path) { Ok(()) } else { Err(format!("EACCES: the program reads only its own files: {path}")) }
}

/// The whole text of a file (UTF-8, a BOM dropped, at most `MAX_READ`), or None when there is no such file.
#[tauri::command]
async fn read_text(app: AppHandle, path: String) -> Result<Option<String>, String> {
    off_main(move || {
        read_check(&app, &path)?;
        let file = match File::open(&path) {
            Ok(file) => file,
            Err(e) if e.kind() == ErrorKind::NotFound => return Ok(None),
            Err(e) => return Err(io_error(&path, e)),
        };
        let mut bytes = Vec::new();
        file.take(MAX_READ).read_to_end(&mut bytes).map_err(|e| io_error(&path, e))?;
        let text = String::from_utf8_lossy(&bytes);
        Ok(Some(text.strip_prefix('\u{feff}').unwrap_or(&text).to_owned()))
    })
    .await
}

/// The .wav names in C:\Windows\Media, sorted: the alert sounds to choose from in the settings.
#[tauri::command]
fn windows_sounds() -> Vec<String> {
    let Ok(dir) = fs::read_dir(r"C:\Windows\Media") else { return Vec::new() };
    let mut names: Vec<String> = dir
        .filter_map(|entry| entry.ok())
        .map(|entry| entry.file_name().to_string_lossy().into_owned())
        .filter(|name| name.to_ascii_lowercase().ends_with(".wav"))
        .collect();
    names.sort_by_key(|name| name.to_lowercase());
    names
}

#[tauri::command]
async fn file_size(app: AppHandle, path: String) -> Result<u64, String> {
    off_main(move || {
        read_check(&app, &path)?;
        fs::metadata(&path).map(|m| m.len()).map_err(|e| io_error(&path, e))
    })
    .await
}

/// `length` bytes from `position` (fewer at the end of the file), as raw bytes.
#[tauri::command]
async fn read_range(app: AppHandle, path: String, position: u64, length: u64) -> Result<Response, String> {
    off_main(move || {
        read_check(&app, &path)?;
        let mut file = File::open(&path).map_err(|e| io_error(&path, e))?;
        file.seek(SeekFrom::Start(position)).map_err(|e| io_error(&path, e))?;
        let mut data = Vec::new();
        file.take(length.min(MAX_READ)).read_to_end(&mut data).map_err(|e| io_error(&path, e))?;
        Ok(Response::new(data))
    })
    .await
}

/// True for a file directly in `dir`: no «..» or «.» anywhere in the path, the parent is exactly `dir`.
fn inside(dir: &Path, path: &Path) -> bool {
    use std::path::Component;
    let plain = path.components().all(|c| !matches!(c, Component::ParentDir | Component::CurDir));
    plain && path.parent() == Some(dir) && path.file_name().is_some()
}

/// Write a file in the launcher's config folder: a temporary file, then a rename, so a crash never leaves half a file.
/// Each write has its own temporary name: two writes of one file at once never share half a file.
static WRITES: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(0);

#[tauri::command]
async fn write_text(app: AppHandle, path: String, text: String) -> Result<(), String> {
    let dir = config_dir(&app)?;
    let target = PathBuf::from(&path);
    if !inside(&dir, &target) {
        return Err(format!("EACCES: writing outside the launcher's config folder is not allowed: {path}"));
    }
    off_main(move || {
        fs::create_dir_all(&dir).map_err(|e| io_error(&path, e))?;
        let n = WRITES.fetch_add(1, std::sync::atomic::Ordering::Relaxed);
        let temporary = target.with_extension(format!("{n}.tmp"));
        fs::write(&temporary, text).map_err(|e| io_error(&path, e))?;
        fs::rename(&temporary, &target).map_err(|e| { let _ = fs::remove_file(&temporary); io_error(&path, e) })
    })
    .await
}

/// Names that only mean this computer or a local network.
const LOCAL_SUFFIXES: [&str; 6] = [".local", ".localhost", ".internal", ".lan", ".home", ".arpa"];

/// The schedule check may ask a public https address (the user pastes the link): no plain http, no login in the
/// address, no IP address (so not this computer or its network), no local names. The address is read by the same
/// parser the request uses, so another spelling («%31…», «0x7f.1», «localhost.», a backslash) does not pass.
fn allowed_url(url: &str) -> bool {
    let Ok(parsed) = url::Url::parse(url) else { return false };
    if parsed.scheme() != "https" || !parsed.username().is_empty() || parsed.password().is_some() {
        return false;
    }
    let Some(url::Host::Domain(host)) = parsed.host() else { return false };
    let host = host.trim_end_matches('.');
    host.contains('.') && !LOCAL_SUFFIXES.iter().any(|suffix| host.ends_with(suffix))
}

/// Is this an address on the internet: not this computer, not a local network (a public name may point there).
fn public_ip(ip: std::net::IpAddr) -> bool {
    use std::net::IpAddr;
    match ip {
        IpAddr::V4(a) => {
            let [first, second, ..] = a.octets();
            !(first == 0 || a.is_loopback() || a.is_private() || a.is_link_local() || a.is_broadcast() || a.is_multicast()
                || (first == 100 && second & 0xc0 == 64))
        }
        IpAddr::V6(a) => match a.to_ipv4_mapped() {
            Some(v4) => public_ip(IpAddr::V4(v4)),
            None => {
                let head = a.segments()[0];
                !(a.is_loopback() || a.is_unspecified() || a.is_multicast() || head & 0xfe00 == 0xfc00 || head & 0xffc0 == 0xfe80)
            }
        },
    }
}

/// The addresses of «host:port» for `http_fetch`: only public ones.
fn public_addresses(address: &str) -> std::io::Result<Vec<std::net::SocketAddr>> {
    use std::net::ToSocketAddrs;
    let found: Vec<_> = address.to_socket_addrs()?.filter(|a| public_ip(a.ip())).collect();
    if found.is_empty() {
        return Err(std::io::Error::other("EACCES: the name leads to a local address"));
    }
    Ok(found)
}

/// The address a redirect leads to: a whole address as it is, a path («/a/b») on the host of `from`; anything else
/// (a relative path, «//host») becomes an address `allowed_url` refuses.
fn redirect_target(from: &str, location: &str) -> String {
    // the scheme in any letter case («HTTPS://»), written in lower case for `allowed_url`
    for scheme in ["https://", "http://"] {
        if location.get(..scheme.len()).is_some_and(|head| head.eq_ignore_ascii_case(scheme)) {
            return format!("{scheme}{}", &location[scheme.len()..]);
        }
    }
    match (location.strip_prefix('/'), from.strip_prefix("https://")) {
        (Some(path), Some(rest)) if !path.starts_with('/') => {
            format!("https://{}/{path}", rest.split(['/', '?', '#']).next().unwrap_or(""))
        }
        _ => String::new(),
    }
}

/// GET (the page text, at most 2 MB) or HEAD of a knowledge-base address, with the response headers.
/// ETag and Last-Modified keep their usual spelling, as the core reads them.
#[tauri::command]
async fn http_fetch(url: String, method: String) -> Result<(String, std::collections::HashMap<String, String>), String> {
    if !allowed_url(&url) {
        return Err(format!("EACCES: only a public https address can be asked: {url}"));
    }
    if method != "GET" && method != "HEAD" {
        return Err(format!("unsupported method {method}"));
    }
    tauri::async_runtime::spawn_blocking(move || {
        // redirects are followed here, each new address checked as the first one was (ureq's own would not check them)
        let agent = ureq::AgentBuilder::new().timeout(std::time::Duration::from_secs(10)).redirects(0).resolver(public_addresses).build();
        let mut url = url;
        let mut hops = 0;
        let response = loop {
            let response = agent.request(&method, &url).set("User-Agent", "Pulse").set("Accept-Language", "ru")
                .call().map_err(|e| e.to_string())?;
            let Some(next) = (300..400).contains(&response.status()).then(|| response.header("Location")).flatten() else { break response };
            let next = redirect_target(&url, next);
            hops += 1;
            if hops > 5 || !allowed_url(&next) {
                return Err(format!("EACCES: the address redirects to one that cannot be asked: {next}"));
            }
            url = next;
        };
        let mut headers = std::collections::HashMap::new();
        for name in response.headers_names() {
            let key = match name.to_ascii_lowercase().as_str() {
                "etag" => "ETag".to_string(),
                "last-modified" => "Last-Modified".to_string(),
                _ => name.clone(),
            };
            if let Some(value) = response.header(&name) {
                headers.insert(key, value.to_string());
            }
        }
        let mut body = String::new();
        if method == "GET" {
            response.into_reader().take(2_000_000).read_to_string(&mut body).map_err(|e| e.to_string())?;
        }
        Ok((body, headers))
    })
    .await
    .map_err(|e| e.to_string())?
}

/// The folder PulsePlus, where Pulse+.exe keeps what outlives one build of the app (it passes the path in `PULSE_HOME`).
/// None for a copy not started from Pulse+.exe (the developer's build).
fn home_dir() -> Option<PathBuf> {
    std::env::var_os("PULSE_HOME").map(PathBuf::from).filter(|dir| dir.is_dir())
}

/// In the maps folder: the SHA-256 of the pack (see `MapsPack`) it was made from, written last.
const MAPS_MARKER: &str = "maps.version";

/// Where the map pictures are: `PULSE_MAPS` (a folder, for tests), else the maps folder of the PulsePlus folder (the
/// pictures, 140 MB, are not in Pulse+.exe: they come as a pack of their own, see `maps_install`), else `data/maps/` next
/// to the program or in a folder above it, as pulse.db. The pictures are read from there, not built into the program.
#[tauri::command]
fn maps_dir() -> Option<String> {
    if let Ok(dir) = std::env::var("PULSE_MAPS") {
        return Some(dir);
    }
    if let Some(dir) = home_dir().map(|home| home.join("maps")).filter(|dir| dir.join("maps.json").is_file() && dir.join(MAPS_MARKER).is_file()) {
        return Some(dir.to_string_lossy().into_owned());
    }
    let exe = std::env::current_exe().ok()?;
    exe.ancestors().skip(1).map(|dir| dir.join("data").join("maps")).find(|dir| dir.join("maps.json").is_file())
        .map(|dir| dir.to_string_lossy().into_owned())
}

/// The bestiary's pictures folder (`data/bestiary` with its `icons`): `PULSE_BESTIARY` (for tests), else next to the
/// program or in a folder above it. It travels in the program's own data, apart from the maps.
#[tauri::command]
fn bestiary_dir() -> Option<String> {
    if let Ok(dir) = std::env::var("PULSE_BESTIARY") {
        return Some(dir);
    }
    let exe = std::env::current_exe().ok()?;
    exe.ancestors().skip(1).map(|dir| dir.join("data").join("bestiary")).find(|dir| dir.join("icons").is_dir())
        .map(|dir| dir.to_string_lossy().into_owned())
}

/// The one game database of Pulse+ (docs/ADR-002-pulse-db.md): `data/pulse.db`, built by tools/build_pulse_db.py.
const PULSE_DB: &str = "pulse.db";
const DB_ROWS: usize = 250_000; // the biggest answer a screen asks for (all the points of the map's index: ~70 000)

/// The schema versions of pulse.db this program reads (launcher/src/core/db/schema.ts DB_SCHEMA; a test keeps the two equal).
const DB_SCHEMA_SUPPORTED: std::ops::RangeInclusive<i64> = 9..=9;
/// The record of the newest database pack: a file of this project's releases (tools/pack_pulse_db.py makes it, docs/ADR-003).
const DB_MANIFEST: &str = "https://github.com/yshu17/aion-pulse/releases/download/db-latest/db_pack.json";
/// The same record for the Aion Legacy database (tools/pack_pulse_db.py --server legacy).
const DB_MANIFEST_LEGACY: &str = "https://github.com/yshu17/aion-pulse/releases/download/db-latest/db_pack_legacy.json";

/// Where a game server's database lives: its file in `data` (the developer's build, an older Pulse+.exe that carried it),
/// the record of that file's pack beside it, the folder of its downloaded pack in `home` (always holding `pulse.db`), and
/// the release record of its newest pack. The program comes without a database (docs/concepts/first-run): the first start
/// asks which server and downloads that one.
#[derive(Debug, PartialEq)]
struct ServerDb {
    file: &'static str,
    record: &'static str,
    home: &'static str,
    manifest: &'static str,
}

fn server_db(server: &str) -> ServerDb {
    match server_db_file(server) {
        Some(file) => ServerDb { file, record: "db_pack_legacy.json", home: "db-legacy", manifest: DB_MANIFEST_LEGACY },
        None => ServerDb { file: PULSE_DB, record: "db_pack.json", home: "db", manifest: DB_MANIFEST },
    }
}

/// A database pack: its zip (size, SHA-256, where it lives), the schema of the database in it and when it was built («2026-11-11T02:37:53Z»:
/// texts of this shape compare as times).
#[derive(serde::Deserialize, serde::Serialize, Clone, Debug, PartialEq)]
struct DbPack {
    schema: i64,
    built: String,
    sha256: String,
    size: u64,
    url: String,
    #[serde(default)]
    content: String,
    #[serde(default)]
    name: String,
}

fn read_pack(path: &Path) -> Option<DbPack> {
    serde_json::from_slice(&fs::read(path).ok()?).ok()
}

/// The database that came with the program: the server's file in `data` next to it or in a folder above it, with the record
/// of its pack (`data/db_pack.json`, made by tools/pack_pulse_db.py) when there is one.
fn bundled_db(db: &ServerDb) -> Option<(PathBuf, Option<DbPack>)> {
    let exe = std::env::current_exe().ok()?;
    let data = exe.ancestors().skip(1).map(|dir| dir.join("data")).find(|dir| dir.join(db.file).is_file())?;
    Some((data.join(db.file), read_pack(&data.join(db.record))))
}

/// The pack the program downloaded: `home/<db.home>/pulse.db` with its record `pack.json` there (written last).
fn installed_db(db: &ServerDb) -> Option<(PathBuf, DbPack)> {
    let dir = home_dir()?.join(db.home);
    let file = dir.join(PULSE_DB);
    if !file.is_file() {
        return None;
    }
    Some((file, read_pack(&dir.join("pack.json"))?))
}

/// Which database is read: the downloaded pack when it is newer than the bundled one and its schema is one this program reads,
/// else the bundled one. Gives the file and the built time of its pack (None for a bundled database without a record).
fn choose_db(bundled: Option<(PathBuf, Option<DbPack>)>, installed: Option<(PathBuf, DbPack)>) -> Option<(PathBuf, Option<String>)> {
    if let Some((path, pack)) = installed {
        let newer = match &bundled {
            Some((_, Some(have))) => pack.built > have.built,
            _ => true,
        };
        if DB_SCHEMA_SUPPORTED.contains(&pack.schema) && newer {
            return Some((path, Some(pack.built)));
        }
    }
    bundled.map(|(path, pack)| (path, pack.map(|p| p.built)))
}

/// The database file of a game server (the setting `server` of config.json, launcher/src/core/settings/server.ts): Aion
/// Empire reads pulse.db (with its packs), Legacy its own file built from the Legacy client, beside it in `data`; the
/// removed hybrid reads Legacy (as serverOf in server.ts). None for Empire or an unknown value.
fn server_db_file(server: &str) -> Option<&'static str> {
    match server {
        "legacy" | "hybrid" => Some("pulse_legacy.db"),
        _ => None,
    }
}

/// The server chosen in config.json («empire» when there is no file or no such setting).
fn configured_server(app: &AppHandle) -> String {
    config_dir(app).ok().and_then(|dir| fs::read(dir.join("config.json")).ok())
        .and_then(|bytes| serde_json::from_slice::<serde_json::Value>(&bytes).ok())
        .and_then(|config| config.get("server").and_then(|v| v.as_str()).map(str::to_owned))
        .unwrap_or_else(|| "empire".into())
}

/// Where the database is: `PULSE_DB` (a file, for tests); else the newest of the server's downloaded pack and its file in
/// `data` (see `choose_db`).
fn pulse_db_path(server: &str) -> Option<PathBuf> {
    if let Ok(file) = std::env::var("PULSE_DB") {
        return Some(PathBuf::from(file));
    }
    let db = server_db(server);
    choose_db(bundled_db(&db), installed_db(&db)).map(|(path, _)| path)
}

/// Is this record a pack to take? Ok(true): newer than `current` and one this program can read; Ok(false): not newer; Err: the record is not usable.
fn pack_wanted(pack: &DbPack, current: Option<&str>) -> Result<bool, String> {
    if !DB_SCHEMA_SUPPORTED.contains(&pack.schema) {
        return Err(format!("the pack's schema {} is not one this program reads: update the program", pack.schema));
    }
    if !update_url_ok(&pack.url) {
        return Err(format!("EACCES: not a file of the Pulse+ releases: {}", pack.url));
    }
    if pack.sha256.len() != 64 || !pack.sha256.chars().all(|c| c.is_ascii_hexdigit()) || pack.size == 0 {
        return Err("the pack's record has no SHA-256 or size".into());
    }
    Ok(current.is_none_or(|have| pack.built.as_str() > have))
}

/// The record of the newest pack, from the release (a few KB; a failure is the caller's to show or to ignore: no network is not an error).
fn fetch_db_manifest(manifest: &str) -> Result<DbPack, String> {
    let agent = ureq::AgentBuilder::new().timeout(std::time::Duration::from_secs(10)).build();
    let response = agent.get(manifest).set("User-Agent", "Pulse").call().map_err(|e| e.to_string())?;
    let mut body = String::new();
    response.into_reader().take(100_000).read_to_string(&mut body).map_err(|e| e.to_string())?;
    serde_json::from_str(&body).map_err(|e| format!("the pack's record does not read: {e}"))
}

/// A database file that was just unpacked: it opens for reading, says the schema of its record and holds NPCs.
fn check_db_file(file: &Path, pack: &DbPack) -> Result<(), String> {
    let db = rusqlite::Connection::open_with_flags(file, rusqlite::OpenFlags::SQLITE_OPEN_READ_ONLY).map_err(|e| e.to_string())?;
    let version: i64 = db.query_row("PRAGMA user_version", [], |row| row.get(0)).map_err(|e| e.to_string())?;
    if version != pack.schema || !DB_SCHEMA_SUPPORTED.contains(&version) {
        return Err(format!("the unpacked database is schema {version}, the record says {}", pack.schema));
    }
    let npcs: i64 = db.query_row("SELECT count(*) FROM npc", [], |row| row.get(0)).map_err(|e| e.to_string())?;
    if npcs == 0 {
        return Err("the unpacked database holds no NPCs".into());
    }
    Ok(())
}

#[derive(serde::Serialize, Default)]
struct DbPackStatus {
    /// A newer pack that this program can read is on the release.
    available: bool,
    size: u64,
    built: String,
    /// The built time of the database in use («» when it has no record).
    current: String,
    /// This copy was started from Pulse+.exe, so it can put the pack in place.
    can_install: bool,
    /// Why there is no answer (no network, an unreadable record); the screen keeps quiet about it.
    error: String,
    /// The server asked about («empire» or «legacy»).
    server: String,
    /// This server has a database on this computer (downloaded or next to the program).
    present: bool,
}

/// Is a newer database pack of a server on the release (the configured one when `server` is not given)? Asked once a little
/// after the start, and by the first start and the settings for each server; no network just means no.
#[tauri::command]
async fn db_pack_status(app: AppHandle, server: Option<String>) -> DbPackStatus {
    let server = server.unwrap_or_else(|| configured_server(&app));
    let server = if server_db_file(&server).is_some() { "legacy".to_string() } else { "empire".to_string() };
    tauri::async_runtime::spawn_blocking(move || {
        let db = server_db(&server);
        let chosen = choose_db(bundled_db(&db), installed_db(&db));
        let present = std::env::var("PULSE_DB").is_ok() || chosen.as_ref().is_some_and(|(path, _)| path.is_file());
        let current = chosen.and_then(|(_, built)| built).unwrap_or_default();
        let mut status = DbPackStatus { current: current.clone(), can_install: home_dir().is_some(), server, present, ..Default::default() };
        match fetch_db_manifest(db.manifest).and_then(|pack| pack_wanted(&pack, (!current.is_empty()).then_some(current.as_str())).map(|wanted| (pack, wanted))) {
            Ok((pack, wanted)) => { status.available = wanted; status.size = pack.size; status.built = pack.built; }
            Err(error) => status.error = error,
        }
        status
    })
    .await
    .unwrap_or_default()
}

/// A database built while the program was running waits beside the old one as `pulse.db.new` (Windows does not let an
/// open file be replaced; tools/build_pulse_db.py leaves it there). It takes the old one's place before the first
/// query of the next start; true when it did.
fn adopt_staged_db(db: &Path) -> bool {
    let mut name = db.as_os_str().to_owned();
    name.push(".new");
    let staged = PathBuf::from(name);
    staged.is_file() && fs::rename(&staged, db).is_ok()
}

/// Only reading statements reach the database: a SELECT (or WITH … SELECT), or a PRAGMA that reads (the version).
fn reading_sql(sql: &str) -> bool {
    let head = sql.trim_start().get(..6).unwrap_or("").to_ascii_lowercase();
    head.starts_with("select") || head.starts_with("with") || head.starts_with("pragma")
}

/// One answer of the database, by columns: names once, then the rows (smaller than an object per row).
#[derive(serde::Serialize, Debug, PartialEq)]
struct DbAnswer {
    columns: Vec<String>,
    rows: Vec<Vec<serde_json::Value>>,
}

/// The connection, opened once and only for reading; the queries of the screens run one at a time on it.
static PULSE: std::sync::Mutex<Option<rusqlite::Connection>> = std::sync::Mutex::new(None);

fn to_sql(value: &serde_json::Value) -> rusqlite::types::Value {
    use rusqlite::types::Value;
    match value {
        serde_json::Value::Null => Value::Null,
        serde_json::Value::Bool(b) => Value::Integer(*b as i64),
        serde_json::Value::Number(n) => n.as_i64().map(Value::Integer).unwrap_or_else(|| Value::Real(n.as_f64().unwrap_or(0.0))),
        serde_json::Value::String(s) => Value::Text(s.clone()),
        other => Value::Text(other.to_string()),
    }
}

/// Run a reading query on an open database; anything that would write is refused.
fn query_db(db: &rusqlite::Connection, sql: &str, params: &[serde_json::Value]) -> Result<DbAnswer, String> {
    use rusqlite::types::ValueRef;
    if !reading_sql(sql) {
        return Err("EPERM: pulse.db is read only".into());
    }
    // the screens repeat the same few queries (a card per click): the compiled statement is kept and reused
    let mut statement = db.prepare_cached(sql).map_err(|e| e.to_string())?;
    if !statement.readonly() {
        return Err("EPERM: pulse.db is read only".into());
    }
    let columns: Vec<String> = statement.column_names().map(|c| c.to_string()).collect();
    let values: Vec<rusqlite::types::Value> = params.iter().map(to_sql).collect();
    let mut rows = statement.query(rusqlite::params_from_iter(values.iter())).map_err(|e| e.to_string())?;
    let mut out = Vec::new();
    while let Some(row) = rows.next().map_err(|e| e.to_string())? {
        if out.len() >= DB_ROWS {
            return Err(format!("E2BIG: more than {DB_ROWS} rows"));
        }
        let mut cells = Vec::with_capacity(columns.len());
        for i in 0..columns.len() {
            cells.push(match row.get_ref(i).map_err(|e| e.to_string())? {
                ValueRef::Null => serde_json::Value::Null,
                ValueRef::Integer(n) => serde_json::Value::from(n),
                ValueRef::Real(f) => serde_json::Value::from(f),
                ValueRef::Text(t) => serde_json::Value::from(String::from_utf8_lossy(t).into_owned()),
                ValueRef::Blob(b) => serde_json::Value::from(b.to_vec()),
            });
        }
        out.push(cells);
    }
    Ok(DbAnswer { columns, rows: out })
}

/// A reading query on pulse.db for the screens' repositories (launcher/src/core/db); `ENOENT` when there is no database.
#[tauri::command]
async fn db_query(app: AppHandle, sql: String, params: Vec<serde_json::Value>) -> Result<DbAnswer, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let mut held = PULSE.lock().map_err(|e| e.to_string())?;
        if held.is_none() {
            let server = configured_server(&app);
            let name = server_db_file(&server).unwrap_or(PULSE_DB);
            let path = pulse_db_path(&server).filter(|path| path.is_file()).ok_or_else(|| format!("ENOENT: {name}"))?;
            adopt_staged_db(&path);
            let db = rusqlite::Connection::open_with_flags(&path, rusqlite::OpenFlags::SQLITE_OPEN_READ_ONLY | rusqlite::OpenFlags::SQLITE_OPEN_NO_MUTEX)
                .map_err(|e| e.to_string())?;
            db.set_prepared_statement_cache_capacity(64);
            *held = Some(db);
        }
        query_db(held.as_ref().unwrap(), &sql, &params)
    })
    .await
    .map_err(|e| e.to_string())?
}

/// Close the open database: the next query opens the file of the server config.json names now (the settings call it
/// after the server changed, then reload the window).
#[tauri::command]
async fn db_reset() -> Result<(), String> {
    off_main(|| {
        *PULSE.lock().map_err(|e| e.to_string())? = None;
        Ok(())
    })
    .await
}

/// Move and resize the overlay window in one step (physical pixels). Two separate calls (position, then size) show one
/// frame with the content in the wrong place while the window grows upwards: the strip jumps.
#[tauri::command]
fn overlay_bounds(app: AppHandle, x: i32, y: i32, width: i32, height: i32) -> Result<(), String> {
    let overlay = app.get_webview_window("overlay").ok_or("no overlay window")?;
    #[cfg(windows)]
    {
        #[link(name = "user32")]
        unsafe extern "system" {
            fn SetWindowPos(hwnd: isize, after: isize, x: i32, y: i32, cx: i32, cy: i32, flags: u32) -> i32;
        }
        const NO_Z_ORDER: u32 = 0x0004;
        const NO_ACTIVATE: u32 = 0x0010;
        const NO_OWNER_Z_ORDER: u32 = 0x0200;
        const NO_COPY_BITS: u32 = 0x0100; // the old picture is not stretched into the new size: nothing flashes while the page repaints
        let hwnd = overlay.hwnd().map_err(|e| e.to_string())?.0 as isize;
        let ok = unsafe { SetWindowPos(hwnd, 0, x, y, width, height, NO_Z_ORDER | NO_ACTIVATE | NO_OWNER_Z_ORDER | NO_COPY_BITS) };
        if ok == 0 { Err("SetWindowPos failed".into()) } else { Ok(()) }
    }
    #[cfg(not(windows))]
    {
        overlay.set_position(tauri::PhysicalPosition::new(x, y)).map_err(|e| e.to_string())?;
        overlay.set_size(tauri::PhysicalSize::new(width.max(0) as u32, height.max(0) as u32)).map_err(|e| e.to_string())
    }
}

/// Clip the overlay window to one rectangle (physical pixels, window coordinates): only that part is drawn and takes the
/// mouse, the rest of the window is as if it were not there (clicks go to the game). Changing the clip is instant: the
/// page is not laid out again, so the hover card, already drawn, appears without a flash or a jump.
#[tauri::command]
fn overlay_clip(app: AppHandle, x: i32, y: i32, width: i32, height: i32) -> Result<(), String> {
    let overlay = app.get_webview_window("overlay").ok_or("no overlay window")?;
    #[cfg(windows)]
    {
        #[link(name = "gdi32")]
        unsafe extern "system" {
            fn CreateRectRgn(x1: i32, y1: i32, x2: i32, y2: i32) -> isize;
        }
        #[link(name = "user32")]
        unsafe extern "system" {
            fn SetWindowRgn(hwnd: isize, region: isize, redraw: i32) -> i32;
        }
        let hwnd = overlay.hwnd().map_err(|e| e.to_string())?.0 as isize;
        // the window owns the region after SetWindowRgn: it is not deleted here
        let region = unsafe { CreateRectRgn(x, y, x + width.max(1), y + height.max(1)) };
        if region == 0 || unsafe { SetWindowRgn(hwnd, region, 1) } == 0 {
            return Err("SetWindowRgn failed".into());
        }
        Ok(())
    }
    #[cfg(not(windows))]
    {
        let _ = (overlay, x, y, width, height);
        Ok(())
    }
}

/// The single file that started this copy: tools/single_exe/Launcher.cs puts its path in `PULSE_LAUNCHER`. None for
/// the developer's build (started directly), which never updates itself.
fn launcher_path() -> Option<PathBuf> {
    std::env::var_os("PULSE_LAUNCHER").map(PathBuf::from).filter(|path| path.is_file())
}

#[derive(serde::Serialize)]
struct UpdateStatus {
    version: String,
    can_install: bool,
}

/// This program's version and whether it can install an update itself (it was started from Pulse+.exe).
#[tauri::command]
fn update_status(app: AppHandle) -> UpdateStatus {
    UpdateStatus { version: app.package_info().version.to_string(), can_install: launcher_path().is_some() }
}

/// The only place an update is downloaded from: a file of this project's GitHub releases.
const RELEASE_FILES: &str = "https://github.com/yshu17/aion-pulse/releases/download/";

/// One part of a release file's address («v2.6.0», «Pulse%2B.exe») once its %XX escapes are decoded: letters, digits and
/// «._+-» only, not «.» or «..». The decoding matters: an address parser turns «%2e%2e» into «..» before asking.
fn release_part_ok(part: &str) -> bool {
    let bytes = part.as_bytes();
    let mut decoded = String::new();
    let mut i = 0;
    while i < bytes.len() {
        let byte = if bytes[i] == b'%' {
            let Some(hex) = part.get(i + 1..i + 3) else { return false };
            let Ok(byte) = u8::from_str_radix(hex, 16) else { return false };
            i += 3;
            byte
        } else {
            i += 1;
            bytes[i - 1]
        };
        if !(byte.is_ascii_alphanumeric() || b"._+-".contains(&byte)) {
            return false;
        }
        decoded.push(byte as char);
    }
    !decoded.is_empty() && !decoded.chars().all(|c| c == '.')
}

/// A file of this project's releases: exactly «<tag>/<file>» after `RELEASE_FILES`.
fn update_url_ok(url: &str) -> bool {
    url.strip_prefix(RELEASE_FILES).is_some_and(|rest| {
        let parts: Vec<&str> = rest.split('/').collect();
        parts.len() == 2 && parts.iter().all(|part| release_part_ok(part))
    })
}

#[derive(Clone, serde::Serialize)]
struct UpdateProgress {
    done: u64,
    total: u64,
}

/// Parts of an update download: one connection to GitHub is slow, several run side by side.
const UPDATE_PARTS: u64 = 8;

/// `size` bytes cut into at most `parts` ranges [from, to] (both ends inclusive), the last one the shortest.
fn split_ranges(size: u64, parts: u64) -> Vec<(u64, u64)> {
    if size == 0 || parts == 0 {
        return Vec::new();
    }
    let chunk = size.div_ceil(parts);
    (0..parts).map(|k| (k * chunk, ((k + 1) * chunk).min(size).saturating_sub(1))).filter(|(from, to)| from <= to && *from < size).collect()
}

enum FetchError {
    /// The server did not answer a range with 206 (or the size is unknown): take the file in one stream.
    NoRanges,
    Failed(String),
}

fn update_agent() -> ureq::Agent {
    ureq::AgentBuilder::new()
        .timeout_connect(std::time::Duration::from_secs(15))
        .timeout_read(std::time::Duration::from_secs(60))
        .build()
}

/// One range into the file at its place; `done` counts the bytes of all the parts.
fn fetch_range(url: &str, path: &Path, from: u64, to: u64, done: &std::sync::atomic::AtomicU64) -> Result<(), FetchError> {
    use std::io::Write;
    use std::sync::atomic::Ordering;
    let failed = |e: &dyn std::fmt::Display| FetchError::Failed(e.to_string());
    let response = update_agent().get(url).set("User-Agent", "Pulse+").set("Range", &format!("bytes={from}-{to}")).call().map_err(|e| failed(&e))?;
    if response.status() != 206 {
        return Err(FetchError::NoRanges);
    }
    let mut reader = response.into_reader();
    let mut file = fs::OpenOptions::new().write(true).open(path).map_err(|e| failed(&e))?;
    file.seek(SeekFrom::Start(from)).map_err(|e| failed(&e))?;
    let mut buffer = vec![0u8; 256 * 1024];
    let mut left = to - from + 1;
    while left > 0 {
        let want = (buffer.len() as u64).min(left) as usize;
        let n = reader.read(&mut buffer[..want]).map_err(|e| failed(&e))?;
        if n == 0 {
            return Err(FetchError::Failed("download is incomplete".into()));
        }
        file.write_all(&buffer[..n]).map_err(|e| failed(&e))?;
        done.fetch_add(n as u64, Ordering::Relaxed);
        left -= n as u64;
    }
    file.sync_all().map_err(|e| failed(&e))
}

/// The file in `UPDATE_PARTS` ranges at once; the bytes written (all of `size`) when every part came.
fn fetch_parts(url: &str, size: u64, path: &Path, progress: &(dyn Fn(u64, u64) + Sync)) -> Result<u64, FetchError> {
    use std::sync::atomic::{AtomicU64, Ordering};
    if size == 0 {
        return Err(FetchError::NoRanges);
    }
    File::create(path).and_then(|file| file.set_len(size)).map_err(|e| FetchError::Failed(e.to_string()))?;
    let done = AtomicU64::new(0);
    let ranges = split_ranges(size, UPDATE_PARTS);
    let results: Vec<Result<(), FetchError>> = std::thread::scope(|scope| {
        let handles: Vec<_> = ranges.iter().map(|&(from, to)| { let done = &done; scope.spawn(move || fetch_range(url, path, from, to, done)) }).collect();
        while handles.iter().any(|handle| !handle.is_finished()) {
            progress(done.load(Ordering::Relaxed), size);
            std::thread::sleep(std::time::Duration::from_millis(250));
        }
        handles.into_iter().map(|handle| handle.join().unwrap_or_else(|_| Err(FetchError::Failed("download thread failed".into())))).collect()
    });
    let mut no_ranges = false;
    for result in results {
        match result {
            Ok(()) => {}
            Err(FetchError::NoRanges) => no_ranges = true,
            Err(failure) => return Err(failure),
        }
    }
    if no_ranges { Err(FetchError::NoRanges) } else { Ok(done.load(Ordering::Relaxed)) }
}

/// The file in one stream (the way before ranges); the bytes written.
fn fetch_single(url: &str, size: u64, path: &Path, progress: &dyn Fn(u64, u64)) -> Result<u64, String> {
    use std::io::Write;
    let response = update_agent().get(url).set("User-Agent", "Pulse+").call().map_err(|e| e.to_string())?;
    let total = response.header("Content-Length").and_then(|v| v.parse().ok()).unwrap_or(size);
    let mut reader = response.into_reader();
    let mut file = File::create(path).map_err(|e| e.to_string())?;
    let mut buffer = vec![0u8; 256 * 1024];
    let (mut done, mut shown) = (0u64, 0u64);
    loop {
        let n = reader.read(&mut buffer).map_err(|e| { let _ = fs::remove_file(path); e.to_string() })?;
        if n == 0 {
            break;
        }
        file.write_all(&buffer[..n]).map_err(|e| e.to_string())?;
        done += n as u64;
        if done - shown >= 1 << 20 {
            shown = done;
            progress(done, total);
        }
    }
    file.sync_all().map_err(|e| e.to_string())?;
    Ok(done)
}

fn sha256_of(path: &Path) -> Result<String, String> {
    use sha2::{Digest, Sha256};
    let mut file = File::open(path).map_err(|e| e.to_string())?;
    let mut hasher = Sha256::new();
    let mut buffer = vec![0u8; 1 << 20];
    loop {
        let n = file.read(&mut buffer).map_err(|e| e.to_string())?;
        if n == 0 {
            return Ok(format!("{:x}", hasher.finalize()));
        }
        hasher.update(&buffer[..n]);
    }
}

/// A release file into `path`, checked: its size (when known) and its SHA-256. The file is taken from several
/// connections at once when the size is known and the server answers ranges (one GitHub connection gives about
/// 13 MB/s, eight give about 35), else in one stream. Nothing is left at `path` when a check fails.
fn download_checked(url: &str, size: u64, want: &str, path: &Path, progress: &(dyn Fn(u64, u64) + Sync)) -> Result<(), String> {
    let done = match fetch_parts(url, size, path, progress) {
        Ok(done) => done,
        Err(FetchError::NoRanges) => fetch_single(url, size, path, progress)?,
        Err(FetchError::Failed(text)) => { let _ = fs::remove_file(path); return Err(text); }
    };
    progress(done, done);
    let problem = if size > 0 && done != size {
        Some("download is incomplete".to_string())
    } else if sha256_of(path)? != want {
        Some("SHA-256 does not match the release notes".to_string())
    } else {
        None
    };
    match problem {
        Some(problem) => { let _ = fs::remove_file(path); Err(problem) }
        None => Ok(()),
    }
}

/// The pack of the map pictures (the whole of data/maps, zipped) that this build of the program wants: tools/single_exe
/// puts `data/maps_pack.json` into the program's data. It names a file of a release of this project; the pack changes
/// only when a map changes, so an update of the program does not carry the maps again.
#[derive(serde::Deserialize, Clone, Debug, PartialEq)]
struct MapsPack {
    sha256: String,
    size: u64,
    url: String,
}

fn maps_pack() -> Option<MapsPack> {
    let exe = std::env::current_exe().ok()?;
    let file = exe.ancestors().skip(1).map(|dir| dir.join("data").join("maps_pack.json")).find(|path| path.is_file())?;
    serde_json::from_slice(&fs::read(file).ok()?).ok()
}

#[derive(serde::Serialize)]
struct MapsStatus {
    /// The maps folder is missing or made from another pack than this build wants: the pack has to come.
    needed: bool,
    /// Some maps are there already (an older pack): the pictures show while the new pack comes.
    installed: bool,
    size: u64,
}

/// Do the map pictures have to be downloaded? Only a program started from Pulse+.exe that carries a pack decides so.
#[tauri::command]
fn maps_status() -> MapsStatus {
    let (Some(home), Some(pack)) = (home_dir(), maps_pack()) else { return MapsStatus { needed: false, installed: false, size: 0 } };
    let have = fs::read_to_string(home.join("maps").join(MAPS_MARKER)).ok().map(|text| text.trim().to_string());
    MapsStatus { needed: have.as_deref() != Some(pack.sha256.as_str()), installed: have.is_some(), size: pack.size }
}

/// Unpack a zip into `dest`; an entry that would leave `dest` («..», an absolute path) stops it.
fn unzip_safe(zip_path: &Path, dest: &Path) -> Result<(), String> {
    let mut archive = zip::ZipArchive::new(File::open(zip_path).map_err(|e| e.to_string())?).map_err(|e| e.to_string())?;
    for i in 0..archive.len() {
        let mut entry = archive.by_index(i).map_err(|e| e.to_string())?;
        // the zip library cuts the root of «/x» or «C:/x» off and takes the rest; such a pack is not one of ours
        let name = entry.name().map_err(|e| e.to_string())?;
        if name.starts_with(['/', '\\']) || name.contains(':') {
            return Err("an unsafe path in the archive".into());
        }
        let relative = entry.enclosed_name().ok_or("an unsafe path in the archive")?;
        let out = dest.join(relative);
        if entry.is_dir() {
            fs::create_dir_all(&out).map_err(|e| e.to_string())?;
            continue;
        }
        if let Some(parent) = out.parent() {
            fs::create_dir_all(parent).map_err(|e| e.to_string())?;
        }
        let mut file = File::create(&out).map_err(|e| e.to_string())?;
        std::io::copy(&mut entry, &mut file).map_err(|e| e.to_string())?;
    }
    Ok(())
}

/// The whole new folder `stage` becomes `target`. The old folder is moved aside to `old` first and kept when the new one
/// cannot take its place, so what was there never vanishes; it is deleted once the swap is done.
fn swap_dir(target: &Path, stage: &Path, old: &Path) -> Result<(), String> {
    let _ = fs::remove_dir_all(old);
    if target.exists() {
        fs::rename(target, old).map_err(|e| format!("the old folder is in use: {e}"))?;
    }
    if let Err(e) = fs::rename(stage, target) {
        if old.exists() {
            let _ = fs::rename(old, target); // the old files stay
        }
        return Err(e.to_string());
    }
    let _ = fs::remove_dir_all(old);
    Ok(())
}

fn put_maps_in_place(home: &Path, stage: &Path) -> Result<(), String> {
    swap_dir(&home.join("maps"), stage, &home.join("maps-old"))
}

static DB_BUSY: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);

/// Download the newest database pack (progress in «db-progress» events), check its size, SHA-256 and the database in it, and
/// put it in the server's folder of `home` (`db`, `db-legacy`) in place of the pack before. The connection to the old file is closed first; the screens read again
/// after this returns (the page reloads). Nothing is replaced when a check fails.
#[tauri::command]
async fn db_pack_install(app: AppHandle, server: Option<String>) -> Result<(), String> {
    use std::sync::atomic::Ordering;
    let home = home_dir().ok_or("this copy was not started from Pulse+.exe: the database comes with the program's data")?;
    if DB_BUSY.swap(true, Ordering::SeqCst) {
        return Err("the database is already coming".into());
    }
    let events = app.clone();
    let db = server_db(&server.unwrap_or_else(|| configured_server(&app)));
    let result = tauri::async_runtime::spawn_blocking(move || -> Result<(), String> {
        let pack = fetch_db_manifest(db.manifest)?;
        let current = choose_db(bundled_db(&db), installed_db(&db)).and_then(|(_, built)| built);
        if !pack_wanted(&pack, current.as_deref())? {
            return Err("the database is up to date".into());
        }
        let want = pack.sha256.to_ascii_lowercase();
        let work = home.join("db-download");
        let _ = fs::remove_dir_all(&work);
        fs::create_dir_all(&work).map_err(|e| e.to_string())?;
        let zip_path = work.join("pulse-db.zip");
        download_checked(&pack.url, pack.size, &want, &zip_path, &|done, total| { let _ = events.emit("db-progress", UpdateProgress { done, total }); })?;
        let stage = work.join("files");
        unzip_safe(&zip_path, &stage)?;
        check_db_file(&stage.join(PULSE_DB), &pack)?;
        fs::write(stage.join("pack.json"), serde_json::to_vec_pretty(&pack).map_err(|e| e.to_string())?).map_err(|e| e.to_string())?; // last: the folder is whole
        // nothing holds the old file open, and no query opens it again until the new folder is in place
        let mut held = PULSE.lock().map_err(|e| e.to_string())?;
        *held = None;
        swap_dir(&home.join(db.home), &stage, &home.join(format!("{}-old", db.home)))?;
        drop(held);
        let _ = fs::remove_dir_all(&work);
        Ok(())
    })
    .await
    .map_err(|e| e.to_string());
    DB_BUSY.store(false, Ordering::SeqCst);
    result?
}

static MAPS_BUSY: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);

/// Download the map pack of this build (progress in «maps-progress» events), check it and put it in place of the old maps
/// folder. The old pictures stay in use until the new folder is whole; nothing is replaced when a check fails.
#[tauri::command]
async fn maps_install(app: AppHandle) -> Result<(), String> {
    use std::sync::atomic::Ordering;
    let home = home_dir().ok_or("this copy was not started from Pulse+.exe: the maps come with the program's data")?;
    let pack = maps_pack().ok_or("this build has no map pack")?;
    if !update_url_ok(&pack.url) {
        return Err(format!("EACCES: not a file of the Pulse+ releases: {}", pack.url));
    }
    let want = pack.sha256.to_ascii_lowercase();
    if want.len() != 64 || !want.chars().all(|c| c.is_ascii_hexdigit()) {
        return Err("the map pack has no SHA-256".into());
    }
    if MAPS_BUSY.swap(true, Ordering::SeqCst) {
        return Err("the maps are already coming".into());
    }
    let events = app.clone();
    let result = tauri::async_runtime::spawn_blocking(move || -> Result<(), String> {
        let work = home.join("maps-download");
        let _ = fs::remove_dir_all(&work);
        fs::create_dir_all(&work).map_err(|e| e.to_string())?;
        let zip_path = work.join("maps.zip");
        download_checked(&pack.url, pack.size, &want, &zip_path, &|done, total| { let _ = events.emit("maps-progress", UpdateProgress { done, total }); })?;
        let stage = work.join("files");
        unzip_safe(&zip_path, &stage)?;
        if !stage.join("maps.json").is_file() {
            return Err("the map pack holds no maps.json".into());
        }
        fs::write(stage.join(MAPS_MARKER), &want).map_err(|e| e.to_string())?; // last: the folder is whole
        put_maps_in_place(&home, &stage)?;
        let _ = fs::remove_dir_all(&work);
        Ok(())
    })
    .await
    .map_err(|e| e.to_string());
    MAPS_BUSY.store(false, Ordering::SeqCst);
    result?
}

/// Download the new Pulse+.exe (progress in «update-progress» events), check its size and its SHA-256 against the
/// release notes, put it in place of the Pulse+.exe that started this copy and start it: it waits for this program to
/// close, unpacks the new build and starts it. This program closes. Nothing is replaced when a check fails.
#[tauri::command]
async fn update_install(app: AppHandle, url: String, size: u64, sha256: String) -> Result<(), String> {
    if !update_url_ok(&url) {
        return Err(format!("EACCES: not a file of the Pulse+ releases: {url}"));
    }
    let want = sha256.to_ascii_lowercase();
    if want.len() != 64 || !want.chars().all(|c| c.is_ascii_hexdigit()) {
        return Err("no SHA256 in the release notes".into());
    }
    let launcher = launcher_path().ok_or("this copy was not started from Pulse+.exe: take the update from the release page")?;
    let dir = app.path().app_local_data_dir().map_err(|e| e.to_string())?.join("update");
    let events = app.clone();
    let fresh = tauri::async_runtime::spawn_blocking(move || -> Result<PathBuf, String> {
        fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
        let part = dir.join("Pulse+.exe.part");
        let done_path = dir.join("Pulse+.exe");
        download_checked(&url, size, &want, &part, &|done, total| { let _ = events.emit("update-progress", UpdateProgress { done, total }); })?;
        fs::rename(&part, &done_path).map_err(|e| e.to_string())?;
        Ok(done_path)
    })
    .await
    .map_err(|e| e.to_string())??;
    // the new file takes the place of the one the user starts (that one is not running: it only started this copy);
    // when that place cannot be written (a protected folder), the new file runs from the update folder
    let target = match fs::copy(&fresh, &launcher) {
        Ok(_) => launcher,
        Err(_) => fresh,
    };
    // started in its own folder: the app folder (this program's) is replaced by it and must not be its current folder
    let folder = target.parent().map(Path::to_path_buf).unwrap_or_else(std::env::temp_dir);
    std::process::Command::new(&target).arg("--wait").arg(std::process::id().to_string()).current_dir(folder)
        .spawn().map_err(|e| e.to_string())?;
    app.exit(0);
    Ok(())
}

/// Where the main window stood when the program was closed (`window.json` in the config folder, physical pixels).
fn window_state_file(app: &AppHandle) -> Option<PathBuf> {
    config_dir(app).ok().map(|dir| dir.join("window.json"))
}

/// Puts the main window back where it was closed. False (the caller centres it) on the first start, after an update
/// (the version differs) or when the saved place is on a screen that is gone.
fn restore_window(app: &AppHandle, main: &tauri::WebviewWindow) -> bool {
    let Some(state) = window_state_file(app)
        .and_then(|file| fs::read(file).ok())
        .and_then(|bytes| serde_json::from_slice::<serde_json::Value>(&bytes).ok())
    else { return false };
    if state["version"].as_str() != Some(app.package_info().version.to_string().as_str()) { return false; }
    let (Some(x), Some(y), Some(w), Some(h)) = (state["x"].as_i64(), state["y"].as_i64(), state["width"].as_u64(), state["height"].as_u64()) else { return false };
    let Ok(monitors) = main.available_monitors() else { return false };
    let visible = monitors.iter().any(|m| {
        let (p, z) = (m.position(), m.size());
        x + 100 > p.x as i64 && x < p.x as i64 + z.width as i64 - 100 && y >= p.y as i64 && y < p.y as i64 + z.height as i64 - 100
    });
    if !visible { return false; }
    let _ = main.set_size(tauri::PhysicalSize::new(w as u32, h as u32));
    let _ = main.set_position(tauri::PhysicalPosition::new(x as i32, y as i32));
    if state["maximized"].as_bool() == Some(true) { let _ = main.maximize(); }
    true
}

/// Remembers the place of the main window; a maximised window keeps the size it had before.
fn save_window(window: &tauri::Window) {
    let app = window.app_handle();
    let Some(file) = window_state_file(app) else { return };
    if window.is_minimized().unwrap_or(false) { return; }
    let maximized = window.is_maximized().unwrap_or(false);
    let old = fs::read(&file).ok().and_then(|bytes| serde_json::from_slice::<serde_json::Value>(&bytes).ok());
    let (mut x, mut y, mut w, mut h) = match &old {
        Some(o) => (o["x"].as_i64(), o["y"].as_i64(), o["width"].as_u64(), o["height"].as_u64()),
        None => (None, None, None, None),
    };
    if !maximized {
        if let (Ok(pos), Ok(size)) = (window.outer_position(), window.inner_size()) {
            (x, y, w, h) = (Some(pos.x as i64), Some(pos.y as i64), Some(size.width as u64), Some(size.height as u64));
        }
    }
    let (Some(x), Some(y), Some(w), Some(h)) = (x, y, w, h) else { return };
    let state = serde_json::json!({ "version": app.package_info().version.to_string(), "x": x, "y": y, "width": w, "height": h, "maximized": maximized });
    if let Some(dir) = file.parent() { let _ = fs::create_dir_all(dir); }
    let _ = fs::write(file, state.to_string());
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        // one program at a time: starting it again brings the running one back from the overlay
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            if let Some(overlay) = app.get_webview_window("overlay") {
                let _ = overlay.hide();
            }
            if let Some(main) = app.get_webview_window("main") {
                let _ = main.emit("pulse-show-main", ());
                let _ = main.show();
                let _ = main.unminimize();
                let _ = main.set_focus();
            }
        }))
        .plugin(tauri_plugin_opener::init())
        .setup(|app| {
            // the version is in the title bar of the window (the page no longer carries it in a corner)
            if let Some(main) = app.get_webview_window("main") {
                let _ = main.set_title(&format!("Pulse+ {}", app.package_info().version));
                // a small screen or a large scale (1080p at 150 % is 1280x720 logical): the window opens no larger than the free area, never below its minimum
                if let Ok(Some(monitor)) = main.current_monitor() {
                    let scale = monitor.scale_factor();
                    let area = monitor.work_area();
                    let width = (area.size.width as f64 / scale).min(1360.0).max(1200.0);
                    let height = (area.size.height as f64 / scale).min(820.0).max(560.0);
                    let _ = main.set_size(tauri::LogicalSize::new(width, height));
                }
                // the first start and the first start after an update: the centre; later starts: where the window was closed
                if !restore_window(app.handle(), &main) {
                    let _ = main.center();
                }
            }
            Ok(())
        })
        // closing the main window ends the program: the hidden overlay must not keep it running
        .on_window_event(|window, event| {
            if window.label() == "main" {
                if let tauri::WindowEvent::CloseRequested { .. } = event {
                    save_window(window);
                    window.app_handle().exit(0);
                }
            }
        })
        .invoke_handler(tauri::generate_handler![config_path, game_running, pulse_config_candidates, windows_sounds, maps_dir, read_text, file_size, read_range, write_text, http_fetch, db_query, db_reset, db_pack_status, db_pack_install, overlay_bounds, overlay_clip, update_status, update_install, bestiary_dir, maps_status, maps_install])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}

#[cfg(test)]
mod tests {
    use super::{server_db, server_db_file, ServerDb, DB_MANIFEST, DB_MANIFEST_LEGACY, adopt_staged_db, check_db_file, choose_db, pack_wanted, swap_dir, DbPack, DB_SCHEMA_SUPPORTED, allowed_url, redirect_target, has_game, inside, needed_name, plain_local, under, put_maps_in_place, query_db, reading_sql, split_ranges, unzip_safe, update_url_ok, MapsPack};
    use std::io::Write;
    use std::path::Path;

    /// A zip in a fresh temporary folder: (name, bytes) entries; returns the folder and the zip's path.
    fn make_zip(tag: &str, entries: &[(&str, &[u8])]) -> (std::path::PathBuf, std::path::PathBuf) {
        let dir = std::env::temp_dir().join(format!("pulse-test-{tag}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        let path = dir.join("pack.zip");
        let mut writer = zip::ZipWriter::new(std::fs::File::create(&path).unwrap());
        let options = zip::write::SimpleFileOptions::default().compression_method(zip::CompressionMethod::Stored);
        for (name, bytes) in entries {
            writer.start_file(*name, options).unwrap();
            writer.write_all(bytes).unwrap();
        }
        writer.finish().unwrap();
        (dir, path)
    }

    #[cfg(windows)]
    #[test]
    fn reads_only_plain_local_paths_of_its_own_files() {
        assert!(plain_local(Path::new(r"C:\Games\Aion\classic\Chat.log")));
        assert!(plain_local(Path::new("C:/Games/Aion/classic/Chat.log")));
        for bad in [r"\\server\share\Chat.log", r"\\?\C:\x\Chat.log", r"C:\a\..\Users\me\secret.txt",
            r"relative\Chat.log", r"C:Chat.log", r"C:\x\secret.txt:a.wav"] {
            assert!(!plain_local(Path::new(bad)), "{bad}");
        }
        assert!(under(Path::new(r"C:\Users\Me\AppData\Pulse"), Path::new(r"c:\users\me\appdata\pulse\counters.json")));
        assert!(under(Path::new(r"C:\Pulse\data\maps"), Path::new(r"C:\Pulse\data\maps\client\df1.jpg")));
        assert!(!under(Path::new(r"C:\Pulse\data\maps"), Path::new(r"C:\Pulse\data\maps")));
        assert!(!under(Path::new(r"C:\Pulse\data\maps"), Path::new(r"C:\Pulse\data\maps2\x.jpg")));
        assert!(needed_name(Path::new(r"D:\Aion\classic\CHAT.LOG")));
        assert!(needed_name(Path::new(r"C:\Windows\Media\Windows Ding.wav")));
        assert!(!needed_name(Path::new(r"C:\Users\me\.ssh\id_rsa")));
        assert!(!needed_name(Path::new(r"C:\Users\me\Chat.log.bak")));
    }

    #[test]
    fn unpacks_a_map_pack_with_its_folders() {
        let (dir, zip) = make_zip("ok", &[("maps.json", b"{}"), ("client/df1.jpg", b"jpg"), ("world/site/bg.png", b"png")]);
        let out = dir.join("out");
        unzip_safe(&zip, &out).unwrap();
        assert_eq!(std::fs::read(out.join("maps.json")).unwrap(), b"{}");
        assert_eq!(std::fs::read(out.join("client").join("df1.jpg")).unwrap(), b"jpg");
        assert_eq!(std::fs::read(out.join("world").join("site").join("bg.png")).unwrap(), b"png");
        let _ = std::fs::remove_dir_all(dir);
    }

    #[test]
    fn refuses_a_pack_that_would_write_outside_its_folder() {
        for evil in ["../escape.txt", "client/../../escape.txt", "/abs.txt", "C:/abs.txt"] {
            let (dir, zip) = make_zip("evil", &[("maps.json", b"{}"), (evil, b"x")]);
            let out = dir.join("out");
            assert!(unzip_safe(&zip, &out).is_err(), "{evil}");
            assert!(!dir.join("escape.txt").exists() && !out.join("escape.txt").exists(), "{evil}");
            let _ = std::fs::remove_dir_all(dir);
        }
    }

    #[test]
    fn a_new_maps_folder_replaces_the_old_one_and_the_old_one_stays_when_that_fails() {
        let home = std::env::temp_dir().join(format!("pulse-test-home-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&home);
        std::fs::create_dir_all(home.join("maps")).unwrap();
        std::fs::write(home.join("maps").join("maps.json"), "old").unwrap();
        let stage = home.join("maps-download").join("files");
        std::fs::create_dir_all(&stage).unwrap();
        std::fs::write(stage.join("maps.json"), "new").unwrap();
        put_maps_in_place(&home, &stage).unwrap();
        assert_eq!(std::fs::read_to_string(home.join("maps").join("maps.json")).unwrap(), "new");
        assert!(!home.join("maps-old").exists() && !stage.exists());
        // no stage folder: the swap fails and the maps of before are back
        assert!(put_maps_in_place(&home, &home.join("missing")).is_err());
        assert_eq!(std::fs::read_to_string(home.join("maps").join("maps.json")).unwrap(), "new");
        assert!(!home.join("maps-old").exists());
        let _ = std::fs::remove_dir_all(home);
    }

    #[test]
    fn the_settings_open_only_a_chat_log() {
        let named = |path: &str| super::config_names(&serde_json::json!({ "chat_log": path }));
        for good in [r"D:\Aion\classic\Chat.log", r"D:\Aion\chat_old.txt", r"D:\x\MyChat.LOG"] {
            assert_eq!(named(good).len(), 1, "{good}");
        }
        for bad in [r"C:\Users\me\.ssh\id_rsa", r"C:\Users\me\passwords.txt", r"C:\chat\secret.kdbx", r"C:\x\chat.db"] {
            assert!(named(bad).is_empty(), "{bad}");
        }
    }

    #[test]
    fn a_name_that_resolves_to_a_local_address_is_not_asked() {
        for local in ["127.0.0.1", "10.1.2.3", "172.16.0.1", "192.168.0.1", "169.254.1.1", "0.0.0.0", "100.64.0.1",
            "::1", "::", "fc00::1", "fd12::1", "fe80::1", "::ffff:192.168.0.1"] {
            assert!(!super::public_ip(local.parse().unwrap()), "{local}");
        }
        for public in ["93.184.216.34", "140.82.112.3", "198.18.0.1", "2606:4700::1111"] {
            assert!(super::public_ip(public.parse().unwrap()), "{public}");
        }
    }

    #[test]
    fn reads_the_descriptor_of_a_map_pack() {
        let text = r#"{"sha256":"ab12","size":139000000,"url":"https://github.com/yshu17/aion-pulse/releases/download/v2.0.4/maps-ab12.zip","extra":1}"#;
        let pack: MapsPack = serde_json::from_str(text).unwrap();
        assert_eq!(pack.size, 139_000_000);
        assert!(update_url_ok(&pack.url));
        assert!(serde_json::from_str::<MapsPack>(r#"{"size":1}"#).is_err());
    }

    #[test]
    fn splits_a_download_into_ranges_that_cover_every_byte_once() {
        assert_eq!(split_ranges(10, 4), vec![(0, 2), (3, 5), (6, 8), (9, 9)]);
        assert_eq!(split_ranges(8, 8), (0..8).map(|k| (k, k)).collect::<Vec<_>>());
        assert_eq!(split_ranges(3, 8), vec![(0, 0), (1, 1), (2, 2)]); // fewer bytes than parts
        assert_eq!(split_ranges(184_591_360, 8).last(), Some(&(161_517_440, 184_591_359)));
        assert!(split_ranges(0, 8).is_empty());
        for size in [1u64, 7, 100, 184_591_360] {
            let ranges = split_ranges(size, 8);
            assert_eq!(ranges.first().map(|r| r.0), Some(0));
            assert_eq!(ranges.last().map(|r| r.1), Some(size - 1));
            assert!(ranges.windows(2).all(|w| w[0].1 + 1 == w[1].0));
        }
    }

    #[test]
    fn downloads_updates_only_from_the_project_releases() {
        assert!(update_url_ok("https://github.com/yshu17/aion-pulse/releases/download/v2.1.0/Pulse+.exe"));
        assert!(!update_url_ok("https://github.com/yshu17/aion-pulse/releases/download/"));
        assert!(!update_url_ok("https://github.com/someone/aion-pulse/releases/download/v2.1.0/Pulse+.exe"));
        assert!(!update_url_ok("http://github.com/yshu17/aion-pulse/releases/download/v2.1.0/Pulse+.exe"));
        assert!(!update_url_ok("https://github.com/yshu17/aion-pulse/releases/download/../../evil/x.exe"));
        assert!(!update_url_ok("https://github.com/yshu17/aion-pulse/releases/download/v2/x.exe?redirect=evil"));
        assert!(!update_url_ok("https://github.com.evil.net/yshu17/aion-pulse/releases/download/v2/x.exe"));
        // GitHub's own spelling of «Pulse+.exe»
        assert!(update_url_ok("https://github.com/yshu17/aion-pulse/releases/download/v2.6.0/Pulse%2B.exe"));
        // escapes that a URL parser turns into «..» or «/» leave the project's releases
        assert!(!update_url_ok("https://github.com/yshu17/aion-pulse/releases/download/%2e%2e/%2e%2e/evil/x.exe"));
        assert!(!update_url_ok("https://github.com/yshu17/aion-pulse/releases/download/%2E%2E/x.exe"));
        assert!(!update_url_ok("https://github.com/yshu17/aion-pulse/releases/download/v2%2fx.exe/y"));
        assert!(!update_url_ok("https://github.com/yshu17/aion-pulse/releases/download/v2/%252e%252e"));
        assert!(!update_url_ok("https://github.com/yshu17/aion-pulse/releases/download/v2/x%2"));
        assert!(!update_url_ok("https://github.com/yshu17/aion-pulse/releases/download/v2/a/b.exe"));
    }

    #[test]
    fn answers_reading_queries_on_the_game_database_and_refuses_writes() {
        let db = rusqlite::Connection::open_in_memory().unwrap();
        db.execute_batch("CREATE TABLE npc (id TEXT, name TEXT, level INTEGER); INSERT INTO npc VALUES ('1', 'Теграк', 60), ('2', 'Гера', NULL);").unwrap();
        let answer = query_db(&db, "SELECT id, name, level FROM npc WHERE id = ?1", &[serde_json::json!("1")]).unwrap();
        assert_eq!(answer.columns, vec!["id", "name", "level"]);
        assert_eq!(answer.rows, vec![vec![serde_json::json!("1"), serde_json::json!("Теграк"), serde_json::json!(60)]]);
        assert_eq!(query_db(&db, "SELECT level FROM npc WHERE id = '2'", &[]).unwrap().rows, vec![vec![serde_json::Value::Null]]);
        assert!(query_db(&db, "DELETE FROM npc", &[]).unwrap_err().starts_with("EPERM"));
        assert!(query_db(&db, "INSERT INTO npc VALUES ('3', 'x', 1)", &[]).is_err());
        assert!(query_db(&db, "ATTACH DATABASE 'other.db' AS other", &[]).unwrap_err().starts_with("EPERM"));
        assert!(query_db(&db, "PRAGMA user_version", &[]).is_ok());
    }

    #[test]
    fn finds_the_game_process_whatever_the_case() {
        let list = |names: &[&str]| names.iter().map(|n| (n.to_string(), 40)).collect::<Vec<_>>();
        assert!(has_game(&list(&["explorer.exe", "Aion.bin"])));
        assert!(has_game(&list(&["AION.BIN"])));
        assert!(!has_game(&list(&["explorer.exe", "aion.bin.exe", "aion.exe"])));
        assert!(!has_game(&[]));
    }

    #[test]
    fn a_closed_game_left_without_threads_is_not_running() {
        // the client exited, but something still holds its process: no threads, no window
        assert!(!has_game(&[("aion.bin".to_string(), 0), ("aion.bin".to_string(), 0)]));
        assert!(has_game(&[("aion.bin".to_string(), 0), ("aion.bin".to_string(), 57)]));
    }

    #[test]
    fn writes_only_files_directly_in_the_config_folder() {
        let dir = Path::new(r"C:\Users\x\AppData\Roaming\com.pulse.launcher");
        assert!(inside(dir, &dir.join("config.json")));
        assert!(inside(dir, &dir.join("config.json.broken")));
        assert!(!inside(dir, &dir.join("..").join("escape.json")));
        assert!(!inside(dir, Path::new(r"C:\Users\x\AppData\Roaming\com.pulse.launcher\..\escape.json")));
        assert!(!inside(dir, &dir.join("sub").join("config.json")));
        assert!(!inside(dir, Path::new(r"C:\Games\Aion\test.txt")));
        assert!(!inside(dir, dir));
    }

    #[test]
    fn asks_only_public_https_addresses() {
        assert!(allowed_url("https://kb.aionempire.com/article/rasapisanie"));
        assert!(allowed_url("https://news.aionempire.net/storage/app/media/schedule-20ru.jpg"));
        assert!(allowed_url("https://example.org:8443/a/b.png?x=1"));
        assert!(!allowed_url("http://kb.aionempire.com/")); // no plain http
        assert!(!allowed_url("https://aionempire.com@evil.net/")); // a login in the address hides the real host
        assert!(!allowed_url("https://127.0.0.1/"));
        assert!(!allowed_url("https://192.168.0.1:8080/router"));
        assert!(!allowed_url("https://[::1]/"));
        assert!(!allowed_url("https://localhost/"));
        assert!(!allowed_url("https://printer.local/"));
        assert!(!allowed_url("https://intranet/")); // no dot: not a public name
        assert!(!allowed_url("https:///nohost"));
        // other spellings of this computer or the local network
        for local in ["https://localhost./x", "https://127.0.0.1./x", "https://0x7f.1/x", "https://2130706433/x",
            "https://router.lan./x", "https://LOCALHOST/x", "https://localhost\\.example.com/x",
            "https://%31%32%37.0.0.1/x", "https://127\u{3002}0\u{3002}0\u{3002}1/x"] {
            assert!(!allowed_url(local), "{local}");
        }
        // a redirect is checked like the first address
        assert_eq!(redirect_target("https://kb.aionempire.com/a?x", "/b/c"), "https://kb.aionempire.com/b/c");
        assert_eq!(redirect_target("https://kb.aionempire.com/a", "https://news.aionempire.net/x"), "https://news.aionempire.net/x");
        assert_eq!(redirect_target("https://kb.aionempire.com/a", "HTTPS://kb.aionempire.com/x"), "https://kb.aionempire.com/x");
        assert!(!allowed_url(&redirect_target("https://kb.aionempire.com/a", "HTTP://kb.aionempire.com/x")));
        assert!(!allowed_url(&redirect_target("https://kb.aionempire.com/a", "http://127.0.0.1/")));
        assert!(!allowed_url(&redirect_target("https://kb.aionempire.com/a", "//evil.local/x")));
        assert!(!allowed_url(&redirect_target("https://kb.aionempire.com/a", "b/c")));
        assert!(!allowed_url("file:///C:/Windows/system.ini"));
    }

    #[test]
    fn only_reading_statements_are_let_through() {
        for ok in ["SELECT 1", "  select 1", "WITH a AS (SELECT 1) SELECT * FROM a", "PRAGMA user_version"] {
            assert!(reading_sql(ok), "{ok}");
        }
        for no in ["", "DELETE FROM npc", "ATTACH DATABASE 'x' AS y", "VACUUM INTO 'x'", "sel"] {
            assert!(!reading_sql(no), "{no}");
        }
    }

    #[test]
    fn a_staged_database_takes_the_old_ones_place() {
        let dir = std::env::temp_dir().join(format!("pulse-test-adopt-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        let db = dir.join("pulse.db");
        std::fs::write(&db, b"old").unwrap();
        assert!(!adopt_staged_db(&db)); // nothing waits
        std::fs::write(dir.join("pulse.db.new"), b"new").unwrap();
        assert!(adopt_staged_db(&db));
        assert_eq!(std::fs::read(&db).unwrap(), b"new");
        assert!(!dir.join("pulse.db.new").exists());
        let _ = std::fs::remove_dir_all(dir);
    }

    fn pack(built: &str, schema: i64) -> DbPack {
        DbPack { schema, built: built.into(), sha256: "a".repeat(64), size: 17_000_000, name: String::new(), content: String::new(),
            url: "https://github.com/yshu17/aion-pulse/releases/download/db-latest/pulse-db-aaaaaaaaaaaa.zip".into() }
    }

    #[test]
    fn the_downloaded_pack_is_read_only_when_it_is_newer_and_readable() {
        let bundled = || Some((std::path::PathBuf::from("bundled.db"), Some(pack("2026-11-01T00:00:00Z", 9))));
        let installed = |built: &str, schema: i64| Some((std::path::PathBuf::from("installed.db"), pack(built, schema)));
        assert_eq!(choose_db(bundled(), installed("2026-11-10T00:00:00Z", 9)).unwrap().0, std::path::PathBuf::from("installed.db"));
        assert_eq!(choose_db(bundled(), installed("2026-10-01T00:00:00Z", 9)).unwrap().0, std::path::PathBuf::from("bundled.db")); // the program came with a newer one
        assert_eq!(choose_db(bundled(), installed("2026-11-10T00:00:00Z", 99)).unwrap().0, std::path::PathBuf::from("bundled.db")); // a schema it cannot read
        assert_eq!(choose_db(None, installed("2026-11-10T00:00:00Z", 9)).unwrap().0, std::path::PathBuf::from("installed.db"));
        assert_eq!(choose_db(bundled(), None).unwrap().1.as_deref(), Some("2026-11-01T00:00:00Z"));
        assert!(choose_db(None, None).is_none());
        assert_eq!(server_db_file("legacy"), Some("pulse_legacy.db"));
        assert_eq!(server_db_file("hybrid"), Some("pulse_legacy.db")); // the removed hybrid: Legacy, like serverOf
        assert_eq!(server_db_file("legacy50"), None); // the removed Legacy 1.0 choice
        assert_eq!(server_db_file("empire"), None);
        assert_eq!(server_db_file("anything"), None);
    }

    #[test]
    fn each_server_has_its_own_database_folder_and_release_record() {
        assert_eq!(server_db("empire"), ServerDb { file: "pulse.db", record: "db_pack.json", home: "db", manifest: DB_MANIFEST });
        assert_eq!(server_db("legacy"), ServerDb { file: "pulse_legacy.db", record: "db_pack_legacy.json", home: "db-legacy", manifest: DB_MANIFEST_LEGACY });
        assert_eq!(server_db("hybrid").home, "db-legacy");
        assert_eq!(server_db("anything").home, "db");
        assert!(super::update_url_ok(&DB_MANIFEST_LEGACY.replace("db_pack_legacy.json", "pulse-legacy-db-aaaaaaaaaaaa.zip")));
    }

    #[test]
    fn a_pack_is_taken_only_when_newer_readable_and_from_the_releases() {
        let ok = pack("2026-11-11T00:00:00Z", 9);
        assert_eq!(pack_wanted(&ok, Some("2026-11-01T00:00:00Z")), Ok(true));
        assert_eq!(pack_wanted(&ok, None), Ok(true));
        assert_eq!(pack_wanted(&ok, Some("2026-11-11T00:00:00Z")), Ok(false));
        assert!(pack_wanted(&pack("2026-11-11T00:00:00Z", 10), None).unwrap_err().contains("schema"));
        let mut elsewhere = ok.clone();
        elsewhere.url = "https://example.com/pulse-db.zip".into();
        assert!(pack_wanted(&elsewhere, None).unwrap_err().starts_with("EACCES"));
        let mut loose = ok.clone();
        loose.sha256 = "abc".into();
        assert!(pack_wanted(&loose, None).is_err());
        assert!(DB_SCHEMA_SUPPORTED.contains(&9));
    }

    #[test]
    fn an_unpacked_database_is_checked_before_it_replaces_the_old_one() {
        let dir = std::env::temp_dir().join(format!("pulse-test-dbpack-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        let file = dir.join("pulse.db");
        let db = rusqlite::Connection::open(&file).unwrap();
        db.execute_batch("CREATE TABLE npc (id TEXT); PRAGMA user_version = 9;").unwrap();
        drop(db);
        assert!(check_db_file(&file, &pack("2026-11-11T00:00:00Z", 9)).unwrap_err().contains("no NPCs")); // empty
        let db = rusqlite::Connection::open(&file).unwrap();
        db.execute("INSERT INTO npc VALUES ('1')", []).unwrap();
        drop(db);
        assert!(check_db_file(&file, &pack("2026-11-11T00:00:00Z", 9)).is_ok());
        assert!(check_db_file(&file, &pack("2026-11-11T00:00:00Z", 8)).unwrap_err().contains("schema")); // the record says another schema
        let _ = std::fs::remove_dir_all(dir);
    }

    #[test]
    fn a_folder_swap_keeps_the_old_files_when_the_new_ones_cannot_come() {
        let dir = std::env::temp_dir().join(format!("pulse-test-swap-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(dir.join("db")).unwrap();
        std::fs::write(dir.join("db").join("pulse.db"), "old").unwrap();
        assert!(swap_dir(&dir.join("db"), &dir.join("missing"), &dir.join("db-old")).is_err());
        assert_eq!(std::fs::read_to_string(dir.join("db").join("pulse.db")).unwrap(), "old");
        std::fs::create_dir_all(dir.join("stage")).unwrap();
        std::fs::write(dir.join("stage").join("pulse.db"), "new").unwrap();
        swap_dir(&dir.join("db"), &dir.join("stage"), &dir.join("db-old")).unwrap();
        assert_eq!(std::fs::read_to_string(dir.join("db").join("pulse.db")).unwrap(), "new");
        assert!(!dir.join("db-old").exists());
        let _ = std::fs::remove_dir_all(dir);
    }
}
