//! Couched s'appelait « Salon » pendant son développement : reprend les connexions, les réglages
//! et le lancement au démarrage de l'ancienne version. Sans effet sur une nouvelle installation.

use std::path::Path;

use crate::startup;

const OLD_IDENTIFIER: &str = "dev.salon.demo";

/// À appeler avant de créer la moindre fenêtre : WebView2 verrouille ces dossiers.
pub fn run(identifier: &str) {
    for var in ["LOCALAPPDATA", "APPDATA"] {
        if let Some(base) = std::env::var_os(var) {
            move_folder(Path::new(&base), identifier);
        }
    }
    // Une version de développement ne doit pas s'inscrire au démarrage à la place de la finale.
    if !cfg!(debug_assertions) {
        startup::migrate();
    }
}

fn move_folder(base: &Path, identifier: &str) {
    let (old, new) = (base.join(OLD_IDENTIFIER), base.join(identifier));
    if !old.is_dir() || new.exists() {
        return;
    }
    // WebView2 garde le dossier verrouillé un court instant après la fermeture de l'ancienne version.
    for _ in 0..20 {
        match std::fs::rename(&old, &new) {
            Ok(()) => return,
            Err(e) => eprintln!("[migration] {} : {e}", old.display()),
        }
        std::thread::sleep(std::time::Duration::from_millis(150));
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reprend_l_ancien_dossier_sans_ecraser_le_nouveau() {
        let base = std::env::temp_dir().join(format!("couched-migrate-{}", std::process::id()));
        std::fs::create_dir_all(base.join(OLD_IDENTIFIER)).unwrap();
        std::fs::write(base.join(OLD_IDENTIFIER).join("a"), b"1").unwrap();
        move_folder(&base, "nouveau");
        let moved = base.join("nouveau").join("a").is_file() && !base.join(OLD_IDENTIFIER).exists();

        std::fs::create_dir_all(base.join(OLD_IDENTIFIER)).unwrap();
        move_folder(&base, "nouveau");
        let kept = base.join("nouveau").join("a").is_file() && base.join(OLD_IDENTIFIER).exists();
        std::fs::remove_dir_all(&base).unwrap();
        assert!(moved && kept);
    }
}
