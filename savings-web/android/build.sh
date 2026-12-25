#!/bin/bash
# สร้าง APK: ต้องมี aapt, dalvik-exchange, zipalign, apksigner, android-23 (แพ็กเกจของ Ubuntu)
# KEYSTORE และ KS_PASS ต้องอยู่นอก repo
set -e; cd "$(dirname "$0")"; J=/usr/lib/android-sdk/platforms/android-23/android.jar; B=$(mktemp -d)
aapt package -f -m -J "$B" -M AndroidManifest.xml -S res -I $J -F "$B/base.apk"
mkdir "$B/cls"; javac -nowarn --release 8 -cp $J -d "$B/cls" "$B"/th/sra/savings/R.java src/th/sra/savings/*.java
(cd "$B" && dalvik-exchange --dex --min-sdk-version=24 --output=classes.dex cls && aapt add base.apk classes.dex >/dev/null)
zipalign -f -p 4 "$B/base.apk" "$B/al.apk"
apksigner sign --ks "$KEYSTORE" --ks-pass env:KS_PASS --out "$1" "$B/al.apk"; rm -rf "$B"
