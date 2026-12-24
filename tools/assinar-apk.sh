#!/usr/bin/env bash
# Assina o APK com a chave fixa (segredo ANDROID_KEYSTORE), para as atualizações se instalarem por cima.
# Uso: ANDROID_KEYSTORE=<PKCS#12 em base64> tools/assinar-apk.sh ficheiro.apk
set -euo pipefail
apk="$1"
signer="$(command -v apksigner || ls -d "${ANDROID_HOME:-/usr/local/lib/android/sdk}"/build-tools/*/apksigner | sort -V | tail -1)"
umask 077
dir="$(mktemp -d)"
trap 'rm -rf "$dir"' EXIT
if ! printf '%s' "$ANDROID_KEYSTORE" | tr -d '[:space:]' | base64 -d > "$dir/chave.p12" 2>/dev/null; then
  echo "::error::O segredo ANDROID_KEYSTORE está incompleto ou mal copiado."; exit 1
fi
# A palavra-passe só abre o ficheiro; o que é secreto é o próprio segredo ANDROID_KEYSTORE.
if ! "$signer" sign --ks "$dir/chave.p12" --ks-type PKCS12 --ks-key-alias miriam360 --ks-pass pass:miriam360 --out "$dir/assinado.apk" "$apk" 2>/dev/null; then
  echo "::error::Não foi possível assinar o APK com o segredo ANDROID_KEYSTORE."; exit 1
fi
"$signer" verify "$dir/assinado.apk" >/dev/null
cat "$dir/assinado.apk" > "$apk"
echo "Assinado com a chave fixa. Código público (SHA-256):"
"$signer" verify --print-certs "$apk" | grep -m1 -oE 'SHA-256 digest: [0-9a-f]+'
