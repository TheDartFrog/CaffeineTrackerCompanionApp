import QtQuick
import QtQuick.Controls as QQC2
import QtQuick.Layouts
import org.kde.plasma.plasmoid
import org.kde.plasma.components as PlasmaComponents
import org.kde.kirigami as Kirigami

PlasmoidItem {
    id: root

    // Pastel pink + cool dark green carbonated palette
    readonly property color colBgDeep: "#0e1e19"
    readonly property color colSurface: "#162f27"
    readonly property color colSurfaceAlt: "#1e3e34"
    readonly property color colBorder: "#346254"
    readonly property color colPink: "#f6b6cf"
    readonly property color colPinkBright: "#ffd6e6"
    readonly property color colMint: "#6fd4b8"
    readonly property color colTextMain: "#f3faf7"
    readonly property color colTextSoft: "#b0cec5"
    readonly property color colTextMuted: "#7fa599"

    property var drinksCatalog: []
    property var brandGroups: []
    property var pendingQueue: []
    property bool isLoading: false
    property bool isSubmitting: false
    property bool isSyncingQueue: false
    property bool isVerifyingAuth: false
    property bool isTimeLive: true
    property bool userEditedDrink: false

    // Inline drawer state (avoids Wayland floating ComboBox popups dismissing the Plasmoid!)
    property string openPicker: "" // "", "brand", "drink"
    property bool showAuthPanel: false
    property string brandFilterText: ""
    property string drinkFilterText: ""

    // Two-step Brand -> Drink selection state
    property string selectedBrandKey: ""
    property string selectedDrinkKey: ""

    property string statusKind: "" // "", "synced", "pending", "error"
    property string statusTitle: ""
    property string statusDetail: ""

    property string selectedDate: ""
    property string selectedTime: ""
    property string selectedCategory: "Coffee"
    property real baseSugar: 0
    property real baseCaffeine: 0
    property real baseVolume: 0
    property bool hasBaseCaffeine: false
    property bool hasBaseVolume: false
    property real activeScale: 1.0

    readonly property bool hasToken: (Plasmoid.configuration.apiToken || "").trim().length > 0

    Plasmoid.icon: Qt.resolvedUrl("../images/icon.svg")
    toolTipMainText: i18n("The Energy Chart")
    toolTipSubText: pendingQueue.length > 0
        ? i18n("%1 pending offline entries", pendingQueue.length)
        : i18n("Click to log a caffeinated drink")

    function pad2(n) {
        return n < 10 ? "0" + n : String(n);
    }

    function quantizeNow() {
        const stepMs = 5 * 60 * 1000;
        const rounded = new Date(Math.round(Date.now() / stepMs) * stepMs);
        selectedDate = rounded.getFullYear() + "-" + pad2(rounded.getMonth() + 1) + "-" + pad2(rounded.getDate());
        selectedTime = pad2(rounded.getHours()) + ":" + pad2(rounded.getMinutes());
    }

    function nudgeMinutes(delta) {
        isTimeLive = false;
        const dp = selectedDate.split("-");
        const tp = selectedTime.split(":");
        if (dp.length !== 3 || tp.length !== 2) {
            quantizeNow();
            return;
        }
        const dt = new Date(Number(dp[0]), Number(dp[1]) - 1, Number(dp[2]), Number(tp[0]), Number(tp[1]), 0, 0);
        dt.setMinutes(dt.getMinutes() + delta);
        selectedDate = dt.getFullYear() + "-" + pad2(dt.getMonth() + 1) + "-" + pad2(dt.getDate());
        selectedTime = pad2(dt.getHours()) + ":" + pad2(dt.getMinutes());
    }

    function apiBase() {
        return (Plasmoid.configuration.apiBaseUrl || "https://caffeine.dart-frog.net").trim().replace(/\/+$/, "");
    }

    function rebuildBrandGroups(catalog) {
        const map = {};
        const groups = [];
        for (let i = 0; i < catalog.length; i++) {
            const item = catalog[i];
            const b = String(item.brand || "").trim();
            if (!b) continue;
            const key = b.toLowerCase();
            if (!map[key]) {
                map[key] = {
                    brandKey: key,
                    brand: b,
                    totalCount: 0,
                    drinks: []
                };
                groups.push(map[key]);
            }
            map[key].totalCount += (Number(item.count) || 1);
            map[key].drinks.push(item);
        }
        for (let j = 0; j < groups.length; j++) {
            groups[j].drinks.sort(function(a, b) {
                if ((b.count || 0) !== (a.count || 0)) return (b.count || 0) - (a.count || 0);
                return String(b.lastUsed || "").localeCompare(String(a.lastUsed || ""));
            });
        }
        groups.sort(function(a, b) {
            return b.totalCount - a.totalCount;
        });
        brandGroups = groups;
    }

    function getActiveBrandGroup() {
        if (!selectedBrandKey || selectedBrandKey === "__new__") return null;
        for (let i = 0; i < brandGroups.length; i++) {
            if (brandGroups[i].brandKey === selectedBrandKey) {
                return brandGroups[i];
            }
        }
        return null;
    }

    function getFilteredBrands() {
        const q = brandFilterText.trim().toLowerCase();
        if (!q) return brandGroups;
        const out = [];
        for (let i = 0; i < brandGroups.length; i++) {
            const g = brandGroups[i];
            if (g.brand.toLowerCase().indexOf(q) !== -1) {
                out.push(g);
            }
        }
        return out;
    }

    function getFilteredDrinksForActiveBrand() {
        const g = getActiveBrandGroup();
        if (!g) return [];
        const q = drinkFilterText.trim().toLowerCase();
        if (!q) return g.drinks;
        const out = [];
        for (let i = 0; i < g.drinks.length; i++) {
            const d = g.drinks[i];
            if (String(d.flavour || "").toLowerCase().indexOf(q) !== -1 ||
                String(d.category || "").toLowerCase().indexOf(q) !== -1) {
                out.push(d);
            }
        }
        return out;
    }

    function loadCachedState() {
        try {
            const q = JSON.parse(Plasmoid.configuration.pendingQueueJson || "[]");
            if (Array.isArray(q)) pendingQueue = q;
        } catch (e) {
            pendingQueue = [];
        }

        try {
            const cached = JSON.parse(Plasmoid.configuration.cachedDrinksJson || "[]");
            if (Array.isArray(cached)) {
                drinksCatalog = cached;
                rebuildBrandGroups(cached);
            }
        } catch (e) {
            drinksCatalog = [];
            brandGroups = [];
        }

        try {
            const lastRaw = Plasmoid.configuration.cachedLastDrinkJson || "";
            if (lastRaw && !userEditedDrink) {
                applyDrinkData(JSON.parse(lastRaw), false);
            }
        } catch (e) {}
    }

    function savePendingQueue() {
        Plasmoid.configuration.pendingQueueJson = JSON.stringify(pendingQueue);
    }

    function setStatus(kind, title, detail) {
        statusKind = kind;
        statusTitle = title;
        statusDetail = detail;
    }

    function parseNullableNumber(txt) {
        const cleaned = String(txt || "").trim();
        if (!cleaned || cleaned.toLowerCase() === "n/a") return null;
        const n = Number(cleaned.replace(",", "."));
        return isFinite(n) && n >= 0 ? Math.round(n * 100) / 100 : null;
    }

    function applyDrinkData(item, markTouched) {
        if (!item) return;
        if (markTouched) userEditedDrink = true;
        const b = String(item.brand || "").trim();
        const f = String(item.flavour || "").trim();
        selectedBrandKey = b ? b.toLowerCase() : "";
        selectedDrinkKey = b.toLowerCase() + "|||" + f.toLowerCase();

        if (fullRepRef.brandField) fullRepRef.brandField.text = b;
        if (fullRepRef.flavourField) fullRepRef.flavourField.text = f;
        if (fullRepRef.sugarField) fullRepRef.sugarField.text = (item.sugar === null || item.sugar === undefined) ? "" : String(item.sugar);
        if (fullRepRef.caffeineField) fullRepRef.caffeineField.text = (item.caffeine === null || item.caffeine === undefined) ? "" : String(item.caffeine);
        if (fullRepRef.volumeField) fullRepRef.volumeField.text = (item.volume === null || item.volume === undefined) ? "" : String(item.volume);
        selectedCategory = item.category || "Coffee";

        baseSugar = (item.sugar === null || item.sugar === undefined) ? 0 : Number(item.sugar);
        hasBaseCaffeine = (item.caffeine !== null && item.caffeine !== undefined);
        baseCaffeine = hasBaseCaffeine ? Number(item.caffeine) : 0;
        hasBaseVolume = (item.volume !== null && item.volume !== undefined);
        baseVolume = hasBaseVolume ? Number(item.volume) : 0;
        activeScale = 1.0;
    }

    function selectBrandGroup(group) {
        userEditedDrink = true;
        selectedBrandKey = group.brandKey;
        brandFilterText = "";
        drinkFilterText = "";

        if (group.drinks.length > 0) {
            applyDrinkData(group.drinks[0], true);
        } else if (fullRepRef.brandField) {
            fullRepRef.brandField.text = group.brand;
        }

        // Smoothly advance to Drink selector if this brand has multiple flavours
        openPicker = group.drinks.length > 1 ? "drink" : "";
    }

    function startNewBrand() {
        userEditedDrink = true;
        selectedBrandKey = "__new__";
        selectedDrinkKey = "__new__";
        brandFilterText = "";
        drinkFilterText = "";
        openPicker = "";
        if (fullRepRef.brandField) fullRepRef.brandField.text = "";
        if (fullRepRef.flavourField) fullRepRef.flavourField.text = "";
        if (fullRepRef.sugarField) fullRepRef.sugarField.text = "0";
        if (fullRepRef.caffeineField) fullRepRef.caffeineField.text = "";
        if (fullRepRef.volumeField) fullRepRef.volumeField.text = "";
        hasBaseCaffeine = false;
        hasBaseVolume = false;
        activeScale = 1.0;
        if (fullRepRef.brandField) fullRepRef.brandField.forceActiveFocus();
    }

    function startNewFlavourForBrand() {
        userEditedDrink = true;
        selectedDrinkKey = "__new__";
        drinkFilterText = "";
        openPicker = "";
        if (fullRepRef.flavourField) fullRepRef.flavourField.text = "";
        if (fullRepRef.sugarField) fullRepRef.sugarField.text = "0";
        if (fullRepRef.caffeineField) fullRepRef.caffeineField.text = "";
        if (fullRepRef.volumeField) fullRepRef.volumeField.text = "";
        hasBaseCaffeine = false;
        hasBaseVolume = false;
        activeScale = 1.0;
        if (fullRepRef.flavourField) fullRepRef.flavourField.forceActiveFocus();
    }

    function applyScale(factor) {
        activeScale = factor;
        if (fullRepRef.sugarField) {
            fullRepRef.sugarField.text = String(Math.round(baseSugar * factor * 10) / 10);
        }
        if (fullRepRef.caffeineField && hasBaseCaffeine) {
            fullRepRef.caffeineField.text = String(Math.round(baseCaffeine * factor * 10) / 10);
        }
        if (fullRepRef.volumeField && hasBaseVolume) {
            fullRepRef.volumeField.text = String(Math.round(baseVolume * factor * 10) / 10);
        }
    }

    function verifyAndSaveToken(rawToken) {
        const tok = String(rawToken || "").trim();
        if (!tok) {
            setStatus("error", "Token required", "Paste your passphrase/token before unlocking.");
            return;
        }
        isVerifyingAuth = true;
        const xhr = new XMLHttpRequest();
        xhr.open("POST", apiBase() + "/api/auth/verify");
        xhr.setRequestHeader("Authorization", "Bearer " + tok);
        xhr.onreadystatechange = function() {
            if (xhr.readyState !== XMLHttpRequest.DONE) return;
            isVerifyingAuth = false;
            if (xhr.status === 200) {
                Plasmoid.configuration.apiToken = tok;
                showAuthPanel = false;
                if (fullRepRef.authInput) fullRepRef.authInput.text = "";
                setStatus("synced", "Widget unlocked!", "Your token is saved locally in Plasma widget settings.");
                if (pendingQueue.length > 0) syncPendingQueue();
            } else if (xhr.status === 401) {
                setStatus("error", "Invalid token", "Server rejected that passphrase/token.");
            } else {
                setStatus("error", "Could not verify (HTTP " + xhr.status + ")", "Check your internet connection and API URL.");
            }
        };
        xhr.send();
    }

    function signOutWidget() {
        Plasmoid.configuration.apiToken = "";
        showAuthPanel = false;
        setStatus("pending", "Widget locked", "API token cleared from this widget.");
    }

    function fetchDrinksCatalog() {
        isLoading = true;
        const xhr = new XMLHttpRequest();
        xhr.open("GET", apiBase() + "/api/drinks");
        xhr.onreadystatechange = function() {
            if (xhr.readyState !== XMLHttpRequest.DONE) return;
            isLoading = false;
            if (xhr.status === 200) {
                try {
                    const res = JSON.parse(xhr.responseText);
                    if (Array.isArray(res.drinks)) {
                        drinksCatalog = res.drinks;
                        rebuildBrandGroups(res.drinks);
                        Plasmoid.configuration.cachedDrinksJson = JSON.stringify(res.drinks);
                    }
                    if (res.lastEntry) {
                        Plasmoid.configuration.cachedLastDrinkJson = JSON.stringify(res.lastEntry);
                        if (!userEditedDrink) {
                            applyDrinkData(res.lastEntry, false);
                        }
                    }
                } catch (e) {
                    setStatus("error", "Parse error", "Unexpected catalog payload from API.");
                }
            }
        };
        xhr.send();
    }

    function submitDrink() {
        const token = (Plasmoid.configuration.apiToken || "").trim();
        if (!token) {
            showAuthPanel = true;
            setStatus("error", "Unlock required", "Enter your API passphrase in the Sign In box above to add entries.");
            return;
        }
        const brand = fullRepRef.brandField ? fullRepRef.brandField.text.trim() : "";
        if (!brand) {
            setStatus("error", "Brand required", "Pick a previous brand or type a brand name.");
            return;
        }

        openPicker = "";

        const payload = {
            date: selectedDate,
            time: selectedTime,
            brand: brand,
            flavour: fullRepRef.flavourField ? fullRepRef.flavourField.text.trim() : "",
            sugar: parseNullableNumber(fullRepRef.sugarField ? fullRepRef.sugarField.text : ""),
            caffeine: parseNullableNumber(fullRepRef.caffeineField ? fullRepRef.caffeineField.text : ""),
            volume: parseNullableNumber(fullRepRef.volumeField ? fullRepRef.volumeField.text : ""),
            category: selectedCategory,
            note: fullRepRef.noteField ? fullRepRef.noteField.text.trim() : ""
        };

        isSubmitting = true;
        const xhr = new XMLHttpRequest();
        xhr.open("POST", apiBase() + "/api/entries");
        xhr.setRequestHeader("Content-Type", "application/json");
        xhr.setRequestHeader("Authorization", "Bearer " + token);
        xhr.onreadystatechange = function() {
            if (xhr.readyState !== XMLHttpRequest.DONE) return;
            isSubmitting = false;

            if (xhr.status === 201 || xhr.status === 200) {
                try {
                    const res = JSON.parse(xhr.responseText);
                    setStatus(
                        "synced",
                        "Added to " + res.sheet + " (row " + res.row + ")",
                        payload.brand + (payload.flavour ? " — " + payload.flavour : "") + " · " + payload.time
                    );
                } catch (e) {
                    setStatus("synced", "Added to spreadsheet!", payload.brand + " · " + payload.time);
                }
                if (fullRepRef.noteField) fullRepRef.noteField.text = "";
                isTimeLive = true;
                quantizeNow();
                fetchDrinksCatalog();
            } else if (xhr.status === 400 || xhr.status === 401) {
                let msg = "HTTP " + xhr.status;
                try { msg = JSON.parse(xhr.responseText).message || msg; } catch (e) {}
                if (xhr.status === 401) showAuthPanel = true;
                setStatus("error", xhr.status === 401 ? "Invalid token" : "Validation error", msg);
            } else {
                const nextQ = pendingQueue.slice();
                nextQ.push({
                    localId: "q-" + Date.now(),
                    payload: payload
                });
                pendingQueue = nextQ;
                savePendingQueue();
                if (fullRepRef.noteField) fullRepRef.noteField.text = "";
                isTimeLive = true;
                quantizeNow();
                setStatus(
                    "pending",
                    "Saved offline (pending sync)",
                    payload.brand + " queued locally (" + pendingQueue.length + " pending)."
                );
            }
        };
        xhr.send(JSON.stringify(payload));
    }

    function syncPendingQueue() {
        if (isSyncingQueue || pendingQueue.length === 0) return;
        const token = (Plasmoid.configuration.apiToken || "").trim();
        if (!token) {
            showAuthPanel = true;
            return;
        }

        isSyncingQueue = true;
        function processNext() {
            if (pendingQueue.length === 0) {
                isSyncingQueue = false;
                setStatus("synced", "Pending queue synced!", "All offline entries posted to Google Sheets.");
                fetchDrinksCatalog();
                return;
            }
            const item = pendingQueue[0];
            const xhr = new XMLHttpRequest();
            xhr.open("POST", apiBase() + "/api/entries");
            xhr.setRequestHeader("Content-Type", "application/json");
            xhr.setRequestHeader("Authorization", "Bearer " + token);
            xhr.onreadystatechange = function() {
                if (xhr.readyState !== XMLHttpRequest.DONE) return;
                if (xhr.status === 200 || xhr.status === 201) {
                    const rest = pendingQueue.slice(1);
                    pendingQueue = rest;
                    savePendingQueue();
                    processNext();
                } else {
                    isSyncingQueue = false;
                    setStatus("pending", "Sync paused", "Still offline or server returned HTTP " + xhr.status + ".");
                }
            };
            xhr.send(JSON.stringify(item.payload));
        }
        processNext();
    }

    QtObject {
        id: fullRepRef
        property var authInput: null
        property var brandField: null
        property var flavourField: null
        property var sugarField: null
        property var caffeineField: null
        property var volumeField: null
        property var noteField: null
    }

    Timer {
        interval: 5000
        running: root.isTimeLive
        repeat: true
        onTriggered: root.quantizeNow()
    }

    onExpandedChanged: {
        if (expanded) {
            if (isTimeLive) quantizeNow();
            fetchDrinksCatalog();
            if (pendingQueue.length > 0 && hasToken) syncPendingQueue();
        } else {
            // Always collapse inline pickers when closing the widget so nothing stays open
            openPicker = "";
            brandFilterText = "";
            drinkFilterText = "";
        }
    }

    Component.onCompleted: {
        quantizeNow();
        loadCachedState();
        fetchDrinksCatalog();
    }

    compactRepresentation: MouseArea {
        id: compactRoot
        hoverEnabled: true
        cursorShape: Qt.PointingHandCursor
        onClicked: root.expanded = !root.expanded

        Item {
            id: iconCanvas
            readonly property real s: Math.max(16, Math.min(parent.width, parent.height) - 2)
            width: s
            height: s
            anchors.centerIn: parent

            // Layer 1: Dark green tile + pastel pink carbonated liquid body
            Image {
                anchors.fill: parent
                source: Qt.resolvedUrl("../images/icon-bg.svg")
                sourceSize.width: 96
                sourceSize.height: 96
                fillMode: Image.PreserveAspectFit
                smooth: true
            }

            // Layer 2: Live GPU-animated bubbles rising smoothly inside the liquid
            Item {
                id: liquidBubbleZone
                x: iconCanvas.s * 0.34
                y: iconCanvas.s * 0.40
                width: iconCanvas.s * 0.32
                height: iconCanvas.s * 0.39
                clip: true

                Repeater {
                    model: [
                        { xFrac: 0.22, sizeFrac: 0.068, delay: 0,    dur: 2100, drift:  0.04 },
                        { xFrac: 0.62, sizeFrac: 0.082, delay: 550,  dur: 2500, drift: -0.05 },
                        { xFrac: 0.40, sizeFrac: 0.058, delay: 1150, dur: 1900, drift:  0.03 },
                        { xFrac: 0.74, sizeFrac: 0.062, delay: 1650, dur: 2300, drift: -0.04 }
                    ]

                    Rectangle {
                        id: taskBubble
                        readonly property real startX: liquidBubbleZone.width * modelData.xFrac
                        readonly property real driftPx: iconCanvas.s * modelData.drift
                        width: Math.max(2.2, iconCanvas.s * modelData.sizeFrac)
                        height: width
                        radius: width / 2
                        x: startX
                        y: liquidBubbleZone.height * (0.25 + index * 0.16)
                        color: "#fff2f7"
                        opacity: Plasmoid.configuration.showBubbles ? 0.85 : 0.75

                        SequentialAnimation {
                            running: Plasmoid.configuration.showBubbles
                            loops: Animation.Infinite
                            PauseAnimation { duration: modelData.delay }
                            ParallelAnimation {
                                NumberAnimation {
                                    target: taskBubble
                                    property: "y"
                                    from: liquidBubbleZone.height + taskBubble.height
                                    to: -taskBubble.height
                                    duration: modelData.dur
                                    easing.type: Easing.InOutQuad
                                }
                                SequentialAnimation {
                                    NumberAnimation { target: taskBubble; property: "opacity"; from: 0.15; to: 0.92; duration: Math.round(modelData.dur * 0.25) }
                                    NumberAnimation { target: taskBubble; property: "opacity"; from: 0.92; to: 0.85; duration: Math.round(modelData.dur * 0.55) }
                                    NumberAnimation { target: taskBubble; property: "opacity"; from: 0.85; to: 0.0; duration: Math.round(modelData.dur * 0.20) }
                                }
                            }
                        }

                        SequentialAnimation on x {
                            running: Plasmoid.configuration.showBubbles
                            loops: Animation.Infinite
                            NumberAnimation {
                                from: taskBubble.startX - taskBubble.driftPx
                                to: taskBubble.startX + taskBubble.driftPx
                                duration: Math.round(modelData.dur * 0.5)
                                easing.type: Easing.InOutSine
                            }
                            NumberAnimation {
                                from: taskBubble.startX + taskBubble.driftPx
                                to: taskBubble.startX - taskBubble.driftPx
                                duration: Math.round(modelData.dur * 0.5)
                                easing.type: Easing.InOutSine
                            }
                        }
                    }
                }
            }

            // Layer 2b: Tiny fizzy pop bubbles rising gently above the foam into the rim
            Item {
                id: fizzPopZone
                x: iconCanvas.s * 0.32
                y: iconCanvas.s * 0.15
                width: iconCanvas.s * 0.36
                height: iconCanvas.s * 0.24
                clip: true

                Repeater {
                    model: [
                        { xFrac: 0.36, sizeFrac: 0.052, delay: 300,  dur: 2200, col: "#f6b6cf" },
                        { xFrac: 0.68, sizeFrac: 0.044, delay: 1350, dur: 2600, col: "#6fd4b8" }
                    ]

                    Rectangle {
                        id: popBubble
                        width: Math.max(2.0, iconCanvas.s * modelData.sizeFrac)
                        height: width
                        radius: width / 2
                        x: fizzPopZone.width * modelData.xFrac
                        y: fizzPopZone.height * 0.55
                        color: modelData.col
                        opacity: Plasmoid.configuration.showBubbles ? 0.8 : 0.7

                        SequentialAnimation {
                            running: Plasmoid.configuration.showBubbles
                            loops: Animation.Infinite
                            PauseAnimation { duration: modelData.delay }
                            ParallelAnimation {
                                NumberAnimation {
                                    target: popBubble
                                    property: "y"
                                    from: fizzPopZone.height
                                    to: 0
                                    duration: modelData.dur
                                    easing.type: Easing.OutCubic
                                }
                                SequentialAnimation {
                                    NumberAnimation { target: popBubble; property: "opacity"; from: 0.0; to: 0.95; duration: Math.round(modelData.dur * 0.25) }
                                    NumberAnimation { target: popBubble; property: "opacity"; from: 0.95; to: 0.0; duration: Math.round(modelData.dur * 0.75) }
                                }
                            }
                        }
                    }
                }
            }

            // Layer 3: Crisp foam meniscus + mint glass rim on top of bubbles
            Image {
                anchors.fill: parent
                source: Qt.resolvedUrl("../images/icon-rim.svg")
                sourceSize.width: 96
                sourceSize.height: 96
                fillMode: Image.PreserveAspectFit
                smooth: true
            }

            // Subtle pastel-pink hover glow frame
            Rectangle {
                anchors.fill: parent
                radius: iconCanvas.s * 0.22
                color: "transparent"
                border.color: root.colPink
                border.width: compactRoot.containsMouse ? 1.5 : 0
                opacity: compactRoot.containsMouse ? 0.75 : 0
                Behavior on opacity { NumberAnimation { duration: 140 } }
            }

            // Pending offline indicator dot
            Rectangle {
                visible: root.pendingQueue.length > 0
                width: Math.max(8, iconCanvas.s * 0.22)
                height: width
                radius: width / 2
                color: root.colPink
                border.color: root.colBgDeep
                border.width: 1.5
                anchors.right: parent.right
                anchors.top: parent.top
                anchors.margins: 1
            }
        }
    }

    fullRepresentation: Rectangle {
        id: popupBg
        color: root.colBgDeep
        radius: 10
        Layout.minimumWidth: 350
        Layout.minimumHeight: 500
        Layout.preferredWidth: 385
        Layout.preferredHeight: 585

        Component.onCompleted: {
            if (!root.userEditedDrink) {
                root.loadCachedState();
            }
        }

        // Clicking empty background inside the widget closes any open inline picker cleanly
        MouseArea {
            anchors.fill: parent
            enabled: root.openPicker.length > 0
            onClicked: root.openPicker = ""
        }

        ColumnLayout {
            anchors.fill: parent
            spacing: 0

            // Carbonated Header with subtle simple-shapes rising bubbles
            Rectangle {
                Layout.fillWidth: true
                height: 58
                color: root.colSurface
                clip: true

                Rectangle {
                    anchors.left: parent.left
                    anchors.right: parent.right
                    anchors.top: parent.top
                    height: 6
                    color: root.colPink
                    opacity: 0.42
                }

                Repeater {
                    model: Plasmoid.configuration.showBubbles ? 8 : 0
                    Rectangle {
                        property real baseX: 24 + index * 44
                        width: 6 + (index % 3) * 3
                        height: width
                        radius: width / 2
                        x: baseX
                        y: 62
                        color: index % 2 === 0 ? "#44f6b6cf" : "#446fd4b8"
                        border.color: index % 2 === 0 ? "#aaf6b6cf" : "#996fd4b8"
                        border.width: 1

                        SequentialAnimation on y {
                            running: root.expanded && Plasmoid.configuration.showBubbles
                            loops: Animation.Infinite
                            PauseAnimation { duration: index * 340 }
                            NumberAnimation { from: 62; to: -14; duration: 2400 + (index % 4) * 550; easing.type: Easing.InOutSine }
                        }
                    }
                }

                RowLayout {
                    anchors.fill: parent
                    anchors.leftMargin: 12
                    anchors.rightMargin: 8
                    spacing: 6

                    Image {
                        source: Qt.resolvedUrl("../images/icon.svg")
                        Layout.preferredWidth: 28
                        Layout.preferredHeight: 28
                        sourceSize.width: 48
                        sourceSize.height: 48
                    }

                    ColumnLayout {
                        spacing: 0
                        Layout.fillWidth: true
                        QQC2.Label {
                            text: "The Energy Chart"
                            color: root.colTextMain
                            font.bold: true
                            font.pixelSize: 13
                        }
                        QQC2.Label {
                            text: root.isLoading ? "Refreshing..." : (root.brandGroups.length + " brands · " + root.drinksCatalog.length + " drinks")
                            color: root.colTextMuted
                            font.pixelSize: 10
                        }
                    }

                    // Inline Sign-In / Unlock Status Pill
                    Rectangle {
                        height: 24
                        implicitWidth: authPillRow.implicitWidth + 14
                        radius: 12
                        color: root.hasToken ? "#1b4437" : "#472c3a"
                        border.color: root.hasToken ? root.colMint : root.colPink
                        border.width: 1

                        RowLayout {
                            id: authPillRow
                            anchors.centerIn: parent
                            spacing: 5
                            Rectangle {
                                width: 6
                                height: 6
                                radius: 3
                                color: root.hasToken ? root.colMint : root.colPink
                            }
                            QQC2.Label {
                                text: root.hasToken ? "Unlocked" : "Sign In"
                                color: root.hasToken ? root.colMint : root.colPinkBright
                                font.pixelSize: 10
                                font.bold: true
                            }
                        }

                        MouseArea {
                            anchors.fill: parent
                            cursorShape: Qt.PointingHandCursor
                            onClicked: root.showAuthPanel = !root.showAuthPanel
                        }
                    }

                    QQC2.ToolButton {
                        icon.name: "view-refresh"
                        onClicked: root.fetchDrinksCatalog()
                        QQC2.ToolTip.visible: hovered
                        QQC2.ToolTip.text: i18n("Refresh drink list")
                    }

                    QQC2.ToolButton {
                        icon.name: "internet-web-browser"
                        onClicked: Qt.openUrlExternally(root.apiBase())
                        QQC2.ToolTip.visible: hovered
                        QQC2.ToolTip.text: i18n("Open web dashboard & charts")
                    }
                }
            }

            Rectangle { Layout.fillWidth: true; height: 1; color: root.colBorder }

            QQC2.ScrollView {
                Layout.fillWidth: true
                Layout.fillHeight: true
                contentWidth: availableWidth

                ColumnLayout {
                    width: parent.width
                    spacing: 9

                    Item { height: 4 }

                    // Inline Auth / Sign-In Drawer (auto-shown when no token is saved yet, or toggled from header pill)
                    Rectangle {
                        visible: root.showAuthPanel || !root.hasToken
                        Layout.fillWidth: true
                        Layout.leftMargin: 12
                        Layout.rightMargin: 12
                        implicitHeight: authBoxCol.implicitHeight + 18
                        radius: 9
                        color: "#152b25"
                        border.color: root.colPink
                        border.width: 1

                        ColumnLayout {
                            id: authBoxCol
                            anchors.fill: parent
                            anchors.margins: 9
                            spacing: 6

                            RowLayout {
                                Layout.fillWidth: true
                                QQC2.Label {
                                    text: root.hasToken ? "WIDGET ACCESS UNLOCKED" : "SIGN IN TO ADD ENTRIES"
                                    color: root.hasToken ? root.colMint : root.colPinkBright
                                    font.pixelSize: 10
                                    font.bold: true
                                    Layout.fillWidth: true
                                }
                                QQC2.ToolButton {
                                    visible: root.hasToken
                                    text: "✕"
                                    implicitHeight: 22
                                    implicitWidth: 22
                                    onClicked: root.showAuthPanel = false
                                }
                            }

                            QQC2.Label {
                                visible: !root.hasToken
                                text: "The drink list loads publicly, so enter your passphrase once here to save entries from this widget."
                                color: root.colTextSoft
                                font.pixelSize: 11
                                wrapMode: Text.Wrap
                                Layout.fillWidth: true
                            }

                            RowLayout {
                                visible: !root.hasToken
                                Layout.fillWidth: true
                                spacing: 6

                                QQC2.TextField {
                                    id: widgetAuthInput
                                    Layout.fillWidth: true
                                    echoMode: TextInput.Password
                                    placeholderText: "Paste your API passphrase..."
                                    onAccepted: root.verifyAndSaveToken(text)
                                    Component.onCompleted: fullRepRef.authInput = widgetAuthInput
                                }

                                QQC2.Button {
                                    text: root.isVerifyingAuth ? "..." : "Unlock"
                                    enabled: !root.isVerifyingAuth
                                    onClicked: root.verifyAndSaveToken(widgetAuthInput.text)
                                }
                            }

                            RowLayout {
                                visible: root.hasToken
                                Layout.fillWidth: true
                                QQC2.Label {
                                    text: "Saved in widget config (independent from browser)."
                                    color: root.colTextSoft
                                    font.pixelSize: 11
                                    Layout.fillWidth: true
                                }
                                QQC2.Button {
                                    text: "Lock / Sign Out"
                                    onClicked: root.signOutWidget()
                                }
                            }
                        }
                    }

                    // Confirmation / Offline Status Banner
                    Rectangle {
                        visible: root.statusKind.length > 0
                        Layout.fillWidth: true
                        Layout.leftMargin: 12
                        Layout.rightMargin: 12
                        implicitHeight: statusCol.implicitHeight + 16
                        radius: 8
                        color: root.statusKind === "synced" ? "#1e4d3e" : (root.statusKind === "pending" ? "#47303d" : "#55232e")
                        border.color: root.statusKind === "synced" ? root.colMint : root.colPink
                        border.width: 1

                        RowLayout {
                            anchors.fill: parent
                            anchors.margins: 8
                            spacing: 8

                            ColumnLayout {
                                id: statusCol
                                Layout.fillWidth: true
                                spacing: 2
                                QQC2.Label {
                                    text: root.statusTitle
                                    color: root.colTextMain
                                    font.bold: true
                                    font.pixelSize: 12
                                    wrapMode: Text.Wrap
                                    Layout.fillWidth: true
                                }
                                QQC2.Label {
                                    text: root.statusDetail
                                    color: root.colTextSoft
                                    font.pixelSize: 11
                                    wrapMode: Text.Wrap
                                    Layout.fillWidth: true
                                }
                            }

                            QQC2.ToolButton {
                                text: "✕"
                                onClicked: root.setStatus("", "", "")
                            }
                        }
                    }

                    // Pending Offline Sync Bar
                    Rectangle {
                        visible: root.pendingQueue.length > 0
                        Layout.fillWidth: true
                        Layout.leftMargin: 12
                        Layout.rightMargin: 12
                        height: 36
                        radius: 8
                        color: "#2b2029"
                        border.color: root.colPink
                        border.width: 1

                        RowLayout {
                            anchors.fill: parent
                            anchors.leftMargin: 10
                            anchors.rightMargin: 6
                            QQC2.Label {
                                text: root.pendingQueue.length + " offline entry pending"
                                color: root.colPinkBright
                                font.pixelSize: 12
                                Layout.fillWidth: true
                            }
                            QQC2.Button {
                                text: root.isSyncingQueue ? "Syncing..." : "Sync Now"
                                enabled: !root.isSyncingQueue
                                onClicked: root.syncPendingQueue()
                            }
                        }
                    }

                    // Main Form Content
                    ColumnLayout {
                        Layout.fillWidth: true
                        Layout.leftMargin: 12
                        Layout.rightMargin: 12
                        spacing: 9

                        // Two-Step Inline Preset Pickers (1. Brand -> 2. Drink)
                        // Inline drawers stay inside the Plasmoid so clicking outside NEVER dismisses the widget!
                        RowLayout {
                            Layout.fillWidth: true
                            spacing: 6

                            // Step 1: Brand Trigger
                            ColumnLayout {
                                Layout.fillWidth: true
                                spacing: 3
                                QQC2.Label {
                                    text: "1. BRAND (" + root.brandGroups.length + ")"
                                    color: root.colTextMuted
                                    font.pixelSize: 10
                                    font.bold: true
                                }
                                Rectangle {
                                    Layout.fillWidth: true
                                    height: 34
                                    radius: 7
                                    color: root.openPicker === "brand" ? root.colSurfaceAlt : root.colSurface
                                    border.color: root.openPicker === "brand" ? root.colPink : root.colBorder
                                    border.width: 1

                                    RowLayout {
                                        anchors.fill: parent
                                        anchors.leftMargin: 9
                                        anchors.rightMargin: 8
                                        spacing: 4
                                        QQC2.Label {
                                            Layout.fillWidth: true
                                            elide: Text.ElideRight
                                            color: root.colTextMain
                                            font.pixelSize: 12
                                            font.bold: true
                                            text: {
                                                if (root.selectedBrandKey === "__new__") return "New brand...";
                                                const g = root.getActiveBrandGroup();
                                                if (g) return g.brand;
                                                return brandInput.text.trim() || "Pick brand...";
                                            }
                                        }
                                        QQC2.Label {
                                            text: root.openPicker === "brand" ? "▴" : "▾"
                                            color: root.colPink
                                            font.pixelSize: 12
                                        }
                                    }

                                    MouseArea {
                                        anchors.fill: parent
                                        cursorShape: Qt.PointingHandCursor
                                        onClicked: root.openPicker = (root.openPicker === "brand" ? "" : "brand")
                                    }
                                }
                            }

                            // Step 2: Drink Trigger (unlocked once a saved Brand is chosen)
                            ColumnLayout {
                                Layout.fillWidth: true
                                spacing: 3
                                QQC2.Label {
                                    text: {
                                        const g = root.getActiveBrandGroup();
                                        return g ? ("2. DRINK (" + g.drinks.length + ")") : "2. DRINK";
                                    }
                                    color: root.colTextMuted
                                    font.pixelSize: 10
                                    font.bold: true
                                }
                                Rectangle {
                                    property bool unlocked: root.getActiveBrandGroup() !== null
                                    Layout.fillWidth: true
                                    height: 34
                                    radius: 7
                                    opacity: unlocked ? 1.0 : 0.55
                                    color: root.openPicker === "drink" ? root.colSurfaceAlt : root.colSurface
                                    border.color: root.openPicker === "drink" ? root.colPink : root.colBorder
                                    border.width: 1

                                    RowLayout {
                                        anchors.fill: parent
                                        anchors.leftMargin: 9
                                        anchors.rightMargin: 8
                                        spacing: 4
                                        QQC2.Label {
                                            Layout.fillWidth: true
                                            elide: Text.ElideRight
                                            color: root.colTextMain
                                            font.pixelSize: 12
                                            text: {
                                                const g = root.getActiveBrandGroup();
                                                if (!g) return root.selectedBrandKey === "__new__" ? "Custom below" : "Pick brand first";
                                                if (root.selectedDrinkKey === "__new__") return "New flavour...";
                                                return flavourInput.text.trim() || "(Standard)";
                                            }
                                        }
                                        QQC2.Label {
                                            text: root.openPicker === "drink" ? "▴" : "▾"
                                            color: root.colPink
                                            font.pixelSize: 12
                                        }
                                    }

                                    MouseArea {
                                        anchors.fill: parent
                                        enabled: parent.unlocked
                                        cursorShape: enabled ? Qt.PointingHandCursor : Qt.ArrowCursor
                                        onClicked: root.openPicker = (root.openPicker === "drink" ? "" : "drink")
                                    }
                                }
                            }
                        }

                        // Inline Drawer for Brand Selection
                        Rectangle {
                            visible: root.openPicker === "brand"
                            Layout.fillWidth: true
                            implicitHeight: Math.min(220, brandDrawerCol.implicitHeight + 14)
                            radius: 8
                            color: "#11241e"
                            border.color: root.colPink
                            border.width: 1
                            clip: true

                            ColumnLayout {
                                id: brandDrawerCol
                                anchors.fill: parent
                                anchors.margins: 7
                                spacing: 5

                                RowLayout {
                                    Layout.fillWidth: true
                                    spacing: 4
                                    QQC2.TextField {
                                        Layout.fillWidth: true
                                        placeholderText: "Filter brands..."
                                        text: root.brandFilterText
                                        onTextEdited: root.brandFilterText = text
                                    }
                                    QQC2.ToolButton {
                                        text: "✕"
                                        onClicked: root.openPicker = ""
                                    }
                                }

                                ListView {
                                    Layout.fillWidth: true
                                    Layout.fillHeight: true
                                    Layout.preferredHeight: Math.min(155, (count + 1) * 30)
                                    clip: true
                                    spacing: 3
                                    model: {
                                        const arr = [{ isNew: true }];
                                        const filtered = root.getFilteredBrands();
                                        for (let i = 0; i < filtered.length; i++) arr.push(filtered[i]);
                                        return arr;
                                    }
                                    delegate: Rectangle {
                                        width: ListView.view.width
                                        height: 28
                                        radius: 6
                                        color: modelData.isNew
                                            ? "#1b3d33"
                                            : (root.selectedBrandKey === modelData.brandKey ? "#3d2935" : root.colSurface)
                                        border.color: root.selectedBrandKey === modelData.brandKey ? root.colPink : "transparent"
                                        border.width: 1

                                        RowLayout {
                                            anchors.fill: parent
                                            anchors.leftMargin: 8
                                            anchors.rightMargin: 8
                                            QQC2.Label {
                                                Layout.fillWidth: true
                                                elide: Text.ElideRight
                                                text: modelData.isNew ? "+ New custom brand..." : modelData.brand
                                                color: modelData.isNew ? root.colMint : root.colTextMain
                                                font.pixelSize: 12
                                                font.bold: modelData.isNew || root.selectedBrandKey === modelData.brandKey
                                            }
                                            QQC2.Label {
                                                visible: !modelData.isNew
                                                text: (modelData.drinks ? modelData.drinks.length : 0) + " · ×" + (modelData.totalCount || 0)
                                                color: root.colPink
                                                font.pixelSize: 10
                                            }
                                        }

                                        MouseArea {
                                            anchors.fill: parent
                                            cursorShape: Qt.PointingHandCursor
                                            onClicked: {
                                                if (modelData.isNew) {
                                                    root.startNewBrand();
                                                } else {
                                                    root.selectBrandGroup(modelData);
                                                }
                                            }
                                        }
                                    }
                                }
                            }
                        }

                        // Inline Drawer for Drink/Flavour Selection within Chosen Brand
                        Rectangle {
                            visible: root.openPicker === "drink" && root.getActiveBrandGroup() !== null
                            Layout.fillWidth: true
                            implicitHeight: Math.min(220, drinkDrawerCol.implicitHeight + 14)
                            radius: 8
                            color: "#11241e"
                            border.color: root.colPink
                            border.width: 1
                            clip: true

                            ColumnLayout {
                                id: drinkDrawerCol
                                anchors.fill: parent
                                anchors.margins: 7
                                spacing: 5

                                RowLayout {
                                    Layout.fillWidth: true
                                    spacing: 4
                                    QQC2.TextField {
                                        Layout.fillWidth: true
                                        placeholderText: "Filter drinks for this brand..."
                                        text: root.drinkFilterText
                                        onTextEdited: root.drinkFilterText = text
                                    }
                                    QQC2.ToolButton {
                                        text: "✕"
                                        onClicked: root.openPicker = ""
                                    }
                                }

                                ListView {
                                    Layout.fillWidth: true
                                    Layout.fillHeight: true
                                    Layout.preferredHeight: Math.min(155, (count + 1) * 30)
                                    clip: true
                                    spacing: 3
                                    model: {
                                        const arr = [{ isNew: true }];
                                        const filtered = root.getFilteredDrinksForActiveBrand();
                                        for (let i = 0; i < filtered.length; i++) arr.push(filtered[i]);
                                        return arr;
                                    }
                                    delegate: Rectangle {
                                        width: ListView.view.width
                                        height: 28
                                        radius: 6
                                        color: modelData.isNew
                                            ? "#1b3d33"
                                            : (root.selectedDrinkKey === modelData.key ? "#3d2935" : root.colSurface)
                                        border.color: root.selectedDrinkKey === modelData.key ? root.colPink : "transparent"
                                        border.width: 1

                                        RowLayout {
                                            anchors.fill: parent
                                            anchors.leftMargin: 8
                                            anchors.rightMargin: 8
                                            QQC2.Label {
                                                Layout.fillWidth: true
                                                elide: Text.ElideRight
                                                text: modelData.isNew ? "+ New flavour for this brand..." : (modelData.flavour || "(Standard)")
                                                color: modelData.isNew ? root.colMint : root.colTextMain
                                                font.pixelSize: 12
                                                font.bold: modelData.isNew || root.selectedDrinkKey === modelData.key
                                            }
                                            QQC2.Label {
                                                visible: !modelData.isNew
                                                text: (modelData.caffeine === null ? "N/A" : modelData.caffeine + "mg") + " · ×" + (modelData.count || 0)
                                                color: root.colPink
                                                font.pixelSize: 10
                                            }
                                        }

                                        MouseArea {
                                            anchors.fill: parent
                                            cursorShape: Qt.PointingHandCursor
                                            onClicked: {
                                                if (modelData.isNew) {
                                                    root.startNewFlavourForBrand();
                                                } else {
                                                    root.applyDrinkData(modelData, true);
                                                    root.openPicker = "";
                                                }
                                            }
                                        }
                                    }
                                }
                            }
                        }

                        // Date & Live Quantized 5-Minute Time
                        RowLayout {
                            Layout.fillWidth: true
                            QQC2.Label {
                                text: root.isTimeLive ? "DATE & TIME · ● LIVE (5M)" : "DATE & TIME · CUSTOM"
                                color: root.isTimeLive ? root.colMint : root.colPink
                                font.pixelSize: 10
                                font.bold: true
                                Layout.fillWidth: true
                            }
                            QQC2.Button {
                                text: "-5m"
                                implicitHeight: 24
                                onClicked: root.nudgeMinutes(-5)
                            }
                            QQC2.Button {
                                text: "+5m"
                                implicitHeight: 24
                                onClicked: root.nudgeMinutes(5)
                            }
                            QQC2.Button {
                                visible: !root.isTimeLive
                                text: "Live"
                                implicitHeight: 24
                                onClicked: {
                                    root.isTimeLive = true;
                                    root.quantizeNow();
                                }
                            }
                        }

                        RowLayout {
                            Layout.fillWidth: true
                            spacing: 6
                            QQC2.TextField {
                                Layout.fillWidth: true
                                text: root.selectedDate
                                placeholderText: "YYYY-MM-DD"
                                onTextEdited: {
                                    root.isTimeLive = false;
                                    root.selectedDate = text;
                                }
                            }
                            QQC2.TextField {
                                Layout.preferredWidth: 92
                                text: root.selectedTime
                                placeholderText: "HH:MM"
                                onTextEdited: {
                                    root.isTimeLive = false;
                                    root.selectedTime = text;
                                }
                            }
                        }

                        // Brand & Flavour editable fields
                        RowLayout {
                            Layout.fillWidth: true
                            spacing: 6
                            QQC2.TextField {
                                id: brandInput
                                Layout.fillWidth: true
                                placeholderText: "Brand (e.g. Monster)"
                                onTextEdited: {
                                    root.userEditedDrink = true;
                                    const typed = text.trim().toLowerCase();
                                    let matched = false;
                                    for (let i = 0; i < root.brandGroups.length; i++) {
                                        if (root.brandGroups[i].brandKey === typed) {
                                            root.selectedBrandKey = typed;
                                            matched = true;
                                            break;
                                        }
                                    }
                                    if (!matched) root.selectedBrandKey = "__new__";
                                }
                                Component.onCompleted: fullRepRef.brandField = brandInput
                            }
                            QQC2.TextField {
                                id: flavourInput
                                Layout.fillWidth: true
                                placeholderText: "Flavour"
                                onTextEdited: root.userEditedDrink = true
                                Component.onCompleted: fullRepRef.flavourField = flavourInput
                            }
                        }

                        // Category 3-way buttons
                        RowLayout {
                            Layout.fillWidth: true
                            spacing: 6
                            Repeater {
                                model: ["Coffee", "Energy Drink", "Other"]
                                Rectangle {
                                    Layout.fillWidth: true
                                    height: 30
                                    radius: 7
                                    color: root.selectedCategory === modelData ? root.colPink : root.colSurface
                                    border.color: root.selectedCategory === modelData ? root.colPinkBright : root.colBorder
                                    border.width: 1

                                    QQC2.Label {
                                        anchors.centerIn: parent
                                        text: modelData
                                        font.pixelSize: 11
                                        font.bold: true
                                        color: root.selectedCategory === modelData ? "#10211c" : root.colTextSoft
                                    }

                                    MouseArea {
                                        anchors.fill: parent
                                        cursorShape: Qt.PointingHandCursor
                                        onClicked: {
                                            root.userEditedDrink = true;
                                            root.selectedCategory = modelData;
                                        }
                                    }
                                }
                            }
                        }

                        // Portion Quick Scale
                        RowLayout {
                            Layout.fillWidth: true
                            spacing: 5
                            QQC2.Label {
                                text: "SCALE"
                                color: root.colTextMuted
                                font.pixelSize: 10
                                font.bold: true
                            }
                            Repeater {
                                model: [
                                    { label: "½", val: 0.5 },
                                    { label: "¾", val: 0.75 },
                                    { label: "1×", val: 1.0 },
                                    { label: "2×", val: 2.0 }
                                ]
                                Rectangle {
                                    Layout.fillWidth: true
                                    height: 24
                                    radius: 6
                                    color: Math.abs(root.activeScale - modelData.val) < 0.01 ? root.colMint : root.colSurface
                                    border.color: root.colBorder
                                    border.width: 1
                                    QQC2.Label {
                                        anchors.centerIn: parent
                                        text: modelData.label
                                        font.pixelSize: 11
                                        font.bold: true
                                        color: Math.abs(root.activeScale - modelData.val) < 0.01 ? "#10211c" : root.colTextSoft
                                    }
                                    MouseArea {
                                        anchors.fill: parent
                                        cursorShape: Qt.PointingHandCursor
                                        onClicked: root.applyScale(modelData.val)
                                    }
                                }
                            }
                        }

                        // Numeric Specs
                        RowLayout {
                            Layout.fillWidth: true
                            spacing: 6
                            ColumnLayout {
                                Layout.fillWidth: true
                                spacing: 2
                                QQC2.Label { text: "Caffeine (mg)"; color: root.colTextMuted; font.pixelSize: 10 }
                                QQC2.TextField {
                                    id: caffeineInput
                                    Layout.fillWidth: true
                                    placeholderText: "N/A"
                                    Component.onCompleted: fullRepRef.caffeineField = caffeineInput
                                }
                            }
                            ColumnLayout {
                                Layout.fillWidth: true
                                spacing: 2
                                QQC2.Label { text: "Volume (ml)"; color: root.colTextMuted; font.pixelSize: 10 }
                                QQC2.TextField {
                                    id: volumeInput
                                    Layout.fillWidth: true
                                    placeholderText: "N/A"
                                    Component.onCompleted: fullRepRef.volumeField = volumeInput
                                }
                            }
                            ColumnLayout {
                                Layout.fillWidth: true
                                spacing: 2
                                QQC2.Label { text: "Sugar (g)"; color: root.colTextMuted; font.pixelSize: 10 }
                                QQC2.TextField {
                                    id: sugarInput
                                    Layout.fillWidth: true
                                    text: "0"
                                    placeholderText: "0"
                                    Component.onCompleted: fullRepRef.sugarField = sugarInput
                                }
                            }
                        }

                        // Private Note
                        QQC2.TextField {
                            id: noteInput
                            Layout.fillWidth: true
                            placeholderText: "Optional private note..."
                            Component.onCompleted: fullRepRef.noteField = noteInput
                        }

                        // Big Submit Button
                        Rectangle {
                            Layout.fillWidth: true
                            height: 40
                            radius: 9
                            color: root.isSubmitting ? "#9d7a89" : root.colPink

                            QQC2.Label {
                                anchors.centerIn: parent
                                text: root.isSubmitting
                                    ? "Adding to sheet..."
                                    : (!root.hasToken
                                        ? "Sign In Above to Add Entry"
                                        : "Add Entry to " + root.selectedDate.slice(0, 4) + "-sheet")
                                color: "#10211c"
                                font.bold: true
                                font.pixelSize: 13
                            }

                            MouseArea {
                                anchors.fill: parent
                                enabled: !root.isSubmitting
                                cursorShape: Qt.PointingHandCursor
                                onClicked: root.submitDrink()
                            }
                        }

                        Item { height: 6 }
                    }
                }
            }
        }
    }
}
