# The Energy Chart — KDE Plasma 6 Taskbar Widget

Lightweight pure-QML KDE Plasma 6 Plasmoid (`net.dartfrog.caffeine`) matching the pastel-pink + cool-green carbonated theme.

## Install / Update

```bash
chmod +x ./install.sh
./install.sh
```

Then right-click your Plasma panel → **Add or Manage Widgets** → search **The Energy Chart** → add to panel → right-click the widget icon → **Configure The Energy Chart** to enter your API passphrase/token.

## Features
- Defaults to your last logged drink with a live-ticking quantized 5-minute clock (`-5m` / `+5m` nudges + manual override)
- Dropdown of all previously used drinks + option to add new custom drinks
- Category toggle (`Coffee` / `Energy Drink` / `Other`), portion scaling (`½`, `¾`, `1×`, `2×`), and optional private notes
- Offline queue stored in Plasma widget config with automatic sync when back online
- Quick button to open the full web dashboard & charts at `https://caffeine.dart-frog.net`
