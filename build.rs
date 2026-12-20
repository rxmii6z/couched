fn main() {
    // Déclarer les commandes génère les permissions `allow-<commande>` utilisées dans
    // capabilities/ : sans ça, les pages externes (YouTube, Netflix) ne peuvent rien appeler.
    tauri_build::try_build(
        tauri_build::Attributes::new().app_manifest(
            tauri_build::AppManifest::new().commands(&[
                "launcher_ready",
                "open_service",
                "close_service",
                "close_current",
                "go_home",
                "toggle_menu",
                "close_menu",
                "set_prefs",
                "quit_app",
                "set_pointer_speed",
                "list_pictures",
                "read_picture",
                "get_startup",
                "set_startup",
                "open_release",
                "list_dirs",
                "list_films",
                "open_external",
                "media_info",
            ]),
        ),
    )
    .expect("tauri-build");
}
