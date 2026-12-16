#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
BUILD_DIR="$SCRIPT_DIR/build"
APP_NAME="项目态势看板.app"
APP_BUNDLE="$BUILD_DIR/$APP_NAME"
ICONSET_DIR="$BUILD_DIR/AppIcon.iconset"

rm -rf "$BUILD_DIR"
mkdir -p "$APP_BUNDLE/Contents/MacOS" "$APP_BUNDLE/Contents/Resources" /tmp/project-radar-module-cache
export CLANG_MODULE_CACHE_PATH=/tmp/project-radar-module-cache
export TMPDIR=/tmp

# 1. 直接生成标准 macOS .icns 图标
swift -module-cache-path /tmp/project-radar-module-cache "$SCRIPT_DIR/generate_icon.swift" "$APP_BUNDLE/Contents/Resources/AppIcon.icns"

# 2. 编译原生 Swift 应用
swiftc -O \
  -module-cache-path /tmp/project-radar-module-cache \
  -framework AppKit \
  -framework WebKit \
  "$SCRIPT_DIR/ProjectRadarApp.swift" \
  -o "$APP_BUNDLE/Contents/MacOS/ProjectRadar"

# 3. 写入 Info.plist
cat > "$APP_BUNDLE/Contents/Info.plist" <<'EOF'
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>CFBundleDevelopmentRegion</key>
  <string>zh_CN</string>
  <key>CFBundleExecutable</key>
  <string>ProjectRadar</string>
  <key>CFBundleIconFile</key>
  <string>AppIcon</string>
  <key>CFBundleIdentifier</key>
  <string>io.github.fifcc.project-radar</string>
  <key>CFBundleInfoDictionaryVersion</key>
  <string>6.0</string>
  <key>CFBundleName</key>
  <string>项目态势看板</string>
  <key>CFBundleDisplayName</key>
  <string>项目态势看板</string>
  <key>CFBundlePackageType</key>
  <string>APPL</string>
  <key>CFBundleShortVersionString</key>
  <string>1.0.0</string>
  <key>CFBundleVersion</key>
  <string>1</string>
  <key>LSMinimumSystemVersion</key>
  <string>13.0</string>
  <key>NSHighResolutionCapable</key>
  <true/>
</dict>
</plist>
EOF

# 4. 本机临时签名（ad-hoc），保证本机直接正常运行
codesign --force --deep --sign - "$APP_BUNDLE" >/dev/null 2>&1 || true

echo "Built successfully: $APP_BUNDLE"
