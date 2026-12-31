import QtQuick
import QtQuick.Controls as QQC2
import QtQuick.Layouts
import org.kde.kirigami as Kirigami
import org.kde.kcmutils as KCM

KCM.SimpleKCM {
    id: configPage

    property alias cfg_apiBaseUrl: urlField.text
    property alias cfg_apiToken: tokenField.text
    property alias cfg_showBubbles: bubblesCheck.checked

    property string testStatus: ""
    property bool testOk: false

    function testConnection() {
        var base = urlField.text.trim().replace(/\/+$/, "");
        var tok = tokenField.text.trim();
        if (!base) {
            testOk = false;
            testStatus = "Enter your API base URL first.";
            return;
        }
        testStatus = "Testing...";
        var xhr = new XMLHttpRequest();
        xhr.open("POST", base + "/api/auth/verify");
        if (tok) {
            xhr.setRequestHeader("Authorization", "Bearer " + tok);
        }
        xhr.onreadystatechange = function() {
            if (xhr.readyState !== XMLHttpRequest.DONE) return;
            if (xhr.status === 200) {
                testOk = true;
                testStatus = "Connected & token verified!";
            } else if (xhr.status === 401) {
                testOk = false;
                testStatus = "Server reachable, but token was rejected (401).";
            } else if (xhr.status === 503) {
                testOk = false;
                testStatus = "Server reachable, waiting for Worker secrets (503).";
            } else {
                testOk = false;
                testStatus = "Could not reach server (HTTP " + xhr.status + ").";
            }
        };
        xhr.send();
    }

    Kirigami.FormLayout {
        QQC2.TextField {
            id: urlField
            Kirigami.FormData.label: i18n("API Base URL:")
            placeholderText: "https://caffeine.dart-frog.net"
            Layout.fillWidth: true
        }

        RowLayout {
            Kirigami.FormData.label: i18n("API Token:")
            Layout.fillWidth: true
            spacing: 6

            QQC2.TextField {
                id: tokenField
                echoMode: revealCheck.checked ? TextInput.Normal : TextInput.Password
                placeholderText: i18n("Your secret passphrase/token")
                Layout.fillWidth: true
            }

            QQC2.CheckBox {
                id: revealCheck
                text: i18n("Show")
            }
        }

        QQC2.CheckBox {
            id: bubblesCheck
            Kirigami.FormData.label: i18n("Animation:")
            text: i18n("Animated rising fizz bubbles in taskbar icon & widget header")
        }

        RowLayout {
            Kirigami.FormData.label: i18n("Verify:")
            spacing: 10

            QQC2.Button {
                text: i18n("Test Connection")
                icon.name: "network-connect"
                onClicked: configPage.testConnection()
            }

            QQC2.Label {
                text: configPage.testStatus
                color: configPage.testOk ? "#6fd4b8" : "#f6b6cf"
                visible: configPage.testStatus.length > 0
            }
        }
    }
}
