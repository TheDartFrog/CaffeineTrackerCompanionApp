#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PKG_DIR="$SCRIPT_DIR/net.dartfrog.caffeine"
APPLET_ID="net.dartfrog.caffeine"

if kpackagetool6 --type Plasma/Applet --list 2>/dev/null | grep -q "$APPLET_ID"; then
  echo "Upgrading existing Plasma 6 widget: $APPLET_ID"
  kpackagetool6 --type Plasma/Applet --upgrade "$PKG_DIR"
else
  echo "Installing Plasma 6 widget: $APPLET_ID"
  kpackagetool6 --type Plasma/Applet --install "$PKG_DIR"
fi

echo ""
echo "Done! To add it to your KDE taskbar:"
echo "  1. Right-click your taskbar panel -> Add or Manage Widgets"
echo "  2. Search for 'The Energy Chart' and drag it onto your panel"
echo "  3. Right-click the widget icon -> Configure The Energy Chart -> enter your API token"
