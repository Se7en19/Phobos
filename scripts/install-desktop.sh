#!/bin/sh
# Instala Phobos en ~/.local (binario, icono y entrada del menú de apps). Correr tras `pnpm build:app`.
set -eu
root=$(cd "$(dirname "$0")/.." && pwd)
bin="$root/src-tauri/target/release/phobos"
[ -x "$bin" ] || { echo "Falta $bin: corre pnpm build:app primero" >&2; exit 1; }
install -Dm755 "$bin" "$HOME/.local/bin/phobos"
install -Dm644 "$root/src-tauri/icons/icon.png" "$HOME/.local/share/icons/hicolor/512x512/apps/phobos.png"
mkdir -p "$HOME/.local/share/applications"
cat > "$HOME/.local/share/applications/phobos.desktop" <<DESKTOP
[Desktop Entry]
Type=Application
Name=Phobos
Comment=Orquesta agentes de código (Claude Code, Codex, OpenCode, Command Code)
Exec=$HOME/.local/bin/phobos
Icon=$HOME/.local/share/icons/hicolor/512x512/apps/phobos.png
Terminal=false
Categories=Development;IDE;
StartupWMClass=phobos
DESKTOP
command -v update-desktop-database >/dev/null && update-desktop-database "$HOME/.local/share/applications" || true
echo "Instalado: busca «Phobos» en el menú de apps o corre ~/.local/bin/phobos"
