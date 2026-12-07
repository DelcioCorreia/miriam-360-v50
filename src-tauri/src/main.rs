// Miriam 360 · aplicação de ambiente de trabalho (Windows).
// A interface é a mesma da versão web (pasta www/), servida localmente pelo Tauri.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    tauri::Builder::default()
        .run(tauri::generate_context!())
        .expect("não foi possível iniciar a Miriam 360");
}
