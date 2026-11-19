fn main() {
    tauri_build::try_build(tauri_build::Attributes::new().app_manifest(
        tauri_build::AppManifest::new().commands(&["prototype_request", "prototype_save"]),
    ))
    .expect("failed to build Pudly desktop metadata");
}
