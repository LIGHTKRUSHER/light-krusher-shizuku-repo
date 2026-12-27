LIGHT Krusher Shizuku Repo — Folder Unduhan
===========================================

File APK di folder ini memakai nama tetap (satu file per aplikasi).
Kalau ada rilis baru, file yang sama ditimpa otomatis oleh workflow
GitHub Actions (.github/workflows/update-releases.yml) — tidak ada
file versi lama yang menumpuk.

Daftar APK (sesuai modules.json):
- LIGHT-Flow.apk        LIGHT-Flow v1.0.5 — Smooth 60Hz Engine (Shizuku)
- LIGHT-Zenith.apk      LIGHT-Zenith v2.6.0 — VANTA Edition
- LIGHT-Multitool.apk   LIGHT Multitool v1.1.0
- LIGHT-APEX.apk        LIGHT-APEX v7.6 — APEX Tuner
- LIGHT-Vanguard.apk    LIGHT-VANGUARD v1.0.4
- LIGHT-REPO.apk        LIGHT Repo v1.0.0 — Katalog APK native (Jetpack Compose)

Cara update: cukup rilis versi baru di repo GitHub masing-masing dengan
asset .apk. Workflow harian akan mengganti isi file di atas dengan APK
terbaru dan memperbarui version / size / updated / changelog di modules.json.
Bisa juga dipicu manual dari tab Actions → "Update APK dari GitHub Releases".
- LIGHT-Pulse-v1.1.0.zip  LIGHT Pulse v1.1.0 — Plugin AxManager Hybrid Gaming/Daily + Auto Profile, Game Library, Latency Lab (Root/Non-Root)
