mod engine;

use std::{
    fs,
    io::Write,
    path::Path,
    sync::{
        Arc,
        atomic::{AtomicBool, Ordering},
    },
    time::Instant,
};

use base64::{Engine as _, engine::general_purpose::STANDARD};
use engine::{Engine, Request};
use serde_json::Value;
use tauri::{Manager, RunEvent, WebviewWindow, WebviewWindowBuilder, WindowEvent};

const MAX_EXPORT_BYTES: usize = 8 * 1024 * 1024;

#[tauri::command]
async fn prototype_request(
    window: WebviewWindow,
    request: Request,
    engine: tauri::State<'_, Arc<Engine>>,
) -> Result<Value, String> {
    if window.label() != "main" {
        return Err("Desktop request is not allowed in this window.".into());
    }
    let engine = Arc::clone(engine.inner());
    tauri::async_runtime::spawn_blocking(move || engine.request(request))
        .await
        .map_err(|_| "The desktop request could not be processed.")?
}

#[tauri::command]
async fn prototype_save(
    window: WebviewWindow,
    name: String,
    encoding: String,
    contents: String,
    saving: tauri::State<'_, AtomicBool>,
) -> Result<bool, String> {
    if window.label() != "main" || name != "design.codex.json" {
        return Err("This desktop prototype saves native design JSON only.".into());
    }
    if contents.len() > MAX_EXPORT_BYTES {
        return Err("The export exceeds the prototype size limit.".into());
    }
    let bytes = match encoding.as_str() {
        "utf8" => contents.into_bytes(),
        "base64" => STANDARD
            .decode(&contents)
            .map_err(|_| "The export encoding is invalid.")?,
        _ => return Err("The export encoding is invalid.".into()),
    };
    if serde_json::from_slice::<Value>(&bytes).map_or(true, |value| !value.is_object()) {
        return Err("The export is not a valid JSON object.".into());
    }

    if saving.swap(true, Ordering::AcqRel) {
        return Err("An export save dialog is already open.".into());
    }
    struct ResetSaving<'a>(&'a AtomicBool);
    impl Drop for ResetSaving<'_> {
        fn drop(&mut self) {
            self.0.store(false, Ordering::Release);
        }
    }
    let _reset = ResetSaving(saving.inner());
    let destination = rfd::AsyncFileDialog::new()
        .set_parent(&window)
        .set_title("Save Pudly design")
        .set_file_name(name)
        .add_filter("Pudly design JSON", &["json"])
        .save_file()
        .await;
    let Some(destination) = destination else {
        return Ok(false);
    };
    let path = destination.path().to_owned();
    let private_root = window
        .path()
        .app_data_dir()
        .map_err(|_| "Desktop storage is unavailable.")?;
    tauri::async_runtime::spawn_blocking(move || save_export(&path, &private_root, &bytes))
        .await
        .map_err(|_| "The desktop export could not be saved.")?
}

fn save_export(path: &Path, private_root: &Path, bytes: &[u8]) -> Result<bool, String> {
    let failed = "The desktop export could not be saved.";
    let parent = path
        .parent()
        .ok_or(failed)?
        .canonicalize()
        .map_err(|_| failed)?;
    let private_root = private_root.canonicalize().map_err(|_| failed)?;
    let path = parent.join(path.file_name().ok_or(failed)?);
    if parent.starts_with(private_root) || path.extension().is_none_or(|ext| ext != "json") {
        return Err("Choose a .json file outside Pudly's private application storage.".into());
    }
    let replace_existing = match fs::symlink_metadata(&path) {
        Ok(metadata) if metadata.file_type().is_file() => true,
        Ok(_) => return Err("Choose a regular file as the export destination.".into()),
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => false,
        Err(_) => return Err(failed.into()),
    };
    let mut temp = tempfile::NamedTempFile::new_in(parent).map_err(|_| failed)?;
    temp.write_all(bytes).map_err(|_| failed)?;
    temp.as_file().sync_all().map_err(|_| failed)?;
    if replace_existing {
        // NSSavePanel confirms replacement before returning an existing destination.
        temp.persist(&path).map_err(|_| failed)?;
    } else {
        temp.persist_noclobber(&path).map_err(|_| failed)?;
    }
    Ok(true)
}

fn main() {
    let started_at = Instant::now();
    let measure = std::env::var_os("PUDLY_PROTOTYPE_MEASURE").is_some_and(|value| value == "1");
    let app = tauri::Builder::default()
        .invoke_handler(tauri::generate_handler![prototype_request, prototype_save])
        .on_window_event(|window, event| {
            if let WindowEvent::CloseRequested { api, .. } = event {
                api.prevent_close();
                window.app_handle().exit(0);
            }
        })
        .setup(move |app| {
            let resources = app.path().resource_dir()?;
            let data = app.path().app_data_dir()?;
            let engine = Engine::spawn(resources, data, started_at, measure);
            app.manage(engine);
            app.manage(AtomicBool::new(false));

            let config = &app.config().app.windows[0];
            WebviewWindowBuilder::from_config(app, config)?
                .on_navigation(|url| url.scheme() == "tauri" && url.host_str() == Some("localhost"))
                .build()?;
            Ok(())
        })
        .build(tauri::generate_context!())
        .expect("could not start Pudly Desktop Prototype");
    app.run(|handle, event| {
        if matches!(event, RunEvent::Exit) {
            handle.state::<Arc<Engine>>().stop();
        }
    });
}
