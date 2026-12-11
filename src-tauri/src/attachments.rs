// Imágenes pegadas en el chat: se guardan en la caché de la app y los CLIs las leen por ruta.
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use tauri::{AppHandle, Manager};

const MAX_BYTES: usize = 10 * 1024 * 1024;
const KEEP_SECS: u64 = 7 * 24 * 3600;
static COUNTER: AtomicU64 = AtomicU64::new(0);

/// La extensión sale del contenido, nunca del nombre: solo PNG, JPEG, GIF y WebP.
fn image_ext(b: &[u8]) -> Option<&'static str> {
    if b.starts_with(&[0x89, b'P', b'N', b'G', 0x0D, 0x0A, 0x1A, 0x0A]) { Some("png") }
    else if b.starts_with(&[0xFF, 0xD8, 0xFF]) { Some("jpg") }
    else if b.starts_with(b"GIF87a") || b.starts_with(b"GIF89a") { Some("gif") }
    else if b.len() > 12 && &b[..4] == b"RIFF" && &b[8..12] == b"WEBP" { Some("webp") }
    else { None }
}

pub fn dir(app: &AppHandle) -> Result<PathBuf, String> {
    Ok(app.path().app_cache_dir().map_err(|e| e.to_string())?.join("attachments"))
}

fn save_in(dir: &Path, bytes: &[u8]) -> Result<PathBuf, String> {
    if bytes.len() > MAX_BYTES { return Err("The image is larger than 10 MB".into()); }
    let ext = image_ext(bytes).ok_or("Only PNG, JPEG, GIF and WebP images can be attached")?;
    std::fs::create_dir_all(dir).map_err(|e| format!("Could not save the image: {e}"))?;
    // Lo que pasó de la semana se borra al guardar otra imagen.
    for entry in std::fs::read_dir(dir).into_iter().flatten().flatten() {
        let old = entry.metadata().and_then(|m| m.modified()).ok().and_then(|t| t.elapsed().ok()).is_some_and(|age| age.as_secs() > KEEP_SECS);
        if old { let _ = std::fs::remove_file(entry.path()); }
    }
    let stamp = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map_or(0, |d| d.as_millis());
    let path = dir.join(format!("paste-{stamp}-{}.{ext}", COUNTER.fetch_add(1, Ordering::Relaxed)));
    std::fs::write(&path, bytes).map_err(|e| format!("Could not save the image: {e}"))?;
    Ok(path)
}

/// El cuerpo de la llamada son los bytes de la imagen tal cual (sin pasar por JSON).
#[tauri::command]
pub async fn save_image(app: AppHandle, request: tauri::ipc::Request<'_>) -> Result<String, String> {
    let tauri::ipc::InvokeBody::Raw(bytes) = request.body() else { return Err("Expected the raw image bytes".into()) };
    let (dir, bytes) = (dir(&app)?, bytes.clone());
    tauri::async_runtime::spawn_blocking(move || save_in(&dir, &bytes).map(|p| p.display().to_string()))
        .await.map_err(|e| e.to_string())?
}

/// Solo valen archivos de esa carpeta que sigan siendo una imagen; nada más sale hacia el CLI.
pub fn checked(dir: &Path, paths: &[String]) -> Result<Vec<PathBuf>, String> {
    let root = std::fs::canonicalize(dir).map_err(|_| "The pasted image is no longer available".to_string())?;
    paths.iter().map(|p| {
        let real = std::fs::canonicalize(p).map_err(|_| "The pasted image is no longer available".to_string())?;
        let mut head = [0u8; 16];
        let n = std::fs::File::open(&real).and_then(|mut f| std::io::Read::read(&mut f, &mut head)).map_err(|e| e.to_string())?;
        if real.parent() != Some(root.as_path()) || image_ext(&head[..n]).is_none() { return Err("That file is not an attached image".to_string()); }
        Ok(real)
    }).collect()
}

/// Miniaturas del chat: devuelve los bytes solo si el archivo es de verdad una imagen y no pasa de 10 MB.
/// ponytail: cualquier ruta, pero solo contenido de imagen; nada más sale hacia la vista.
fn image_bytes(path: &Path) -> Result<Vec<u8>, String> {
    let gone = || "The image is no longer available".to_string();
    if std::fs::metadata(path).map_err(|_| gone())?.len() > MAX_BYTES as u64 { return Err("The image is larger than 10 MB".into()); }
    let bytes = std::fs::read(path).map_err(|_| gone())?;
    image_ext(&bytes).map(|_| bytes).ok_or_else(|| "That file is not an image".to_string())
}

#[tauri::command]
pub async fn read_image(path: String) -> Result<tauri::ipc::Response, String> {
    tauri::async_runtime::spawn_blocking(move || image_bytes(Path::new(&path)).map(tauri::ipc::Response::new))
        .await.map_err(|e| e.to_string())?
}

fn is_pdf(path: &Path) -> bool {
    let mut head = [0u8; 5];
    path.extension().is_some_and(|e| e.eq_ignore_ascii_case("pdf"))
        && std::fs::File::open(path).and_then(|mut f| std::io::Read::read_exact(&mut f, &mut head)).is_ok()
        && &head == b"%PDF-"
}

/// Un PDF adjunto se abre en el visor del sistema: WebKitGTK no trae lector de PDF.
/// Solo archivos .pdf que empiezan como PDF, para que xdg-open nunca lance otra cosa.
#[tauri::command]
pub fn open_pdf(path: String) -> Result<(), String> {
    let real = std::fs::canonicalize(&path).map_err(|_| "The PDF is no longer available".to_string())?;
    if !is_pdf(&real) { return Err("That file is not a PDF".into()); }
    std::process::Command::new("xdg-open").arg(&real).spawn().map(|_| ()).map_err(|e| format!("Could not open the PDF: {e}"))
}

#[cfg(test)]
mod tests {
    use super::*;

    const PNG: [u8; 12] = [0x89, b'P', b'N', b'G', 0x0D, 0x0A, 0x1A, 0x0A, 0, 0, 0, 0];

    #[test]
    fn only_real_images_are_saved_and_only_from_the_folder() {
        let root = std::env::temp_dir().join(format!("phobos-att-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&root);
        let dir = root.join("attachments");
        assert!(save_in(&dir, b"<svg onload=alert(1)>").is_err());
        assert!(save_in(&dir, &vec![0xFF, 0xD8, 0xFF, 0xE0].repeat(MAX_BYTES)).is_err());
        let saved = save_in(&dir, &PNG).unwrap();
        assert_eq!(saved.extension().unwrap(), "png");
        assert_eq!(checked(&dir, &[saved.display().to_string()]).unwrap().len(), 1);
        std::fs::write(root.join("outside.png"), PNG).unwrap();
        assert!(checked(&dir, &[root.join("outside.png").display().to_string()]).is_err());
        std::fs::write(dir.join("fake.png"), b"not an image at all").unwrap();
        assert!(checked(&dir, &[dir.join("fake.png").display().to_string()]).is_err());
        assert!(checked(&dir, &[dir.join("../outside.png").display().to_string()]).is_err());
        std::fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn previews_read_only_images_and_open_only_pdfs() {
        let root = std::env::temp_dir().join(format!("phobos-prev-{}", std::process::id()));
        std::fs::create_dir_all(&root).unwrap();
        std::fs::write(root.join("a.png"), PNG).unwrap();
        std::fs::write(root.join("secret.txt"), b"token=abc").unwrap();
        std::fs::write(root.join("doc.pdf"), b"%PDF-1.7 x").unwrap();
        std::fs::write(root.join("run.pdf"), b"#!/bin/sh").unwrap();
        assert!(image_bytes(&root.join("a.png")).is_ok());
        assert!(image_bytes(&root.join("secret.txt")).is_err());
        assert!(is_pdf(&root.join("doc.pdf")));
        assert!(!is_pdf(&root.join("run.pdf")));
        assert!(!is_pdf(&root.join("a.png")));
        std::fs::remove_dir_all(root).unwrap();
    }
}
