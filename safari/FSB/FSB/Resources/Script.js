function show(enabled, useSettingsInsteadOfPreferences) {
    if (useSettingsInsteadOfPreferences) {
        document.getElementsByClassName('state-on')[0].innerText = "FSB’s extension is currently on. You can turn it off in the Extensions section of Safari Settings.";
        document.getElementsByClassName('state-off')[0].innerText = "FSB’s extension is currently off. You can turn it on in the Extensions section of Safari Settings.";
        document.getElementsByClassName('state-unknown')[0].innerText = "You can turn on FSB’s extension in the Extensions section of Safari Settings.";
        document.getElementsByClassName('open-preferences')[0].innerText = "Quit and Open Safari Settings…";
    }

    if (typeof enabled === "boolean") {
        document.body.classList.toggle(`state-on`, enabled);
        document.body.classList.toggle(`state-off`, !enabled);
    } else {
        document.body.classList.remove(`state-on`);
        document.body.classList.remove(`state-off`);
    }
}

function openPreferences() {
    webkit.messageHandlers.controller.postMessage("open-preferences");
}

document.querySelector("button.open-preferences").addEventListener("click", openPreferences);

// --- voice input: the microphone ---------------------------------------------
// Swift tells the state with evaluateJavaScript("showMic('granted')"), and the
// course of a test with showMicTest(...) and showMicLevel(...).

const MIC_STATES = {
    granted: "FSB may use the microphone. It listens only while you dictate or talk to it in Safari.",
    undetermined: "FSB has not asked for the microphone yet. Voice input in Safari needs it.",
    denied: "The microphone is off for FSB. Turn it on in System Settings, under Privacy & Security, Microphone.",
    restricted: "This Mac does not let FSB use the microphone.",
};

const MIC_TESTS = {
    listening: () => "Listening. Say something.",
    heard: (detail) => detail === "voice"
        ? "The microphone works, with echo and noise handling."
        : "The microphone works.",
    silent: () => "FSB heard nothing. Check the input in System Settings, under Sound.",
    failed: (detail) => `The microphone did not start (${detail}).`,
};

let micState = "unknown";

function showMic(state) {
    micState = MIC_STATES[state] ? state : "unknown";
    const section = document.getElementById('voiceInput');
    if (!section) return;
    // A test's line stays until the state changes under it, and while it listens.
    const listening = section.dataset.test === "listening";
    if (!listening && (section.dataset.mic !== micState || !section.dataset.test)) {
        document.getElementById('micState').innerText = MIC_STATES[micState] || "Checking the microphone…";
    }
    section.dataset.mic = micState;
}

function showMicTest(phase, detail) {
    const section = document.getElementById('voiceInput');
    const line = MIC_TESTS[phase];
    if (!section || !line) return;
    section.dataset.test = phase;
    document.getElementById('micState').innerText = line(detail);
    document.getElementById('micMeter').hidden = phase !== "listening";
    document.querySelector('button.mic-test').disabled = phase === "listening";
    if (phase !== "listening") showMicLevel(0);
}

function showMicLevel(level) {
    const bar = document.getElementById('micLevel');
    if (bar) bar.style.width = `${Math.round(Math.min(1, Math.max(0, Number(level) || 0)) * 100)}%`;
}

for (const command of ['mic-allow', 'mic-settings', 'mic-test']) {
    document.querySelector(`button.${command}`)
        .addEventListener('click', () => webkit.messageHandlers.controller.postMessage(command));
}

// --- upload_file folder grants ----------------------------------------------
// Populated from Swift via evaluateJavaScript("showGrants([...])").

function showGrants(roots) {
    const list = document.getElementById('grantList');
    const empty = document.getElementById('grantEmpty');
    if (!list || !empty) return;

    list.innerHTML = '';
    const items = Array.isArray(roots) ? roots : [];
    for (const root of items) {
        const li = document.createElement('li');
        li.textContent = root;
        list.appendChild(li);
    }
    empty.style.display = items.length ? 'none' : '';
    list.style.display = items.length ? '' : 'none';
}

document.querySelector('button.grant-folder')
    .addEventListener('click', () => webkit.messageHandlers.controller.postMessage('grant-folder'));

document.querySelector('button.clear-grants')
    .addEventListener('click', () => webkit.messageHandlers.controller.postMessage('clear-grants'));

showGrants([]);
