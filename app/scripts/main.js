// What Navidrome is playing: title, artist and a progress line. Press Back to quit.
var APP = "app.local.navidrome";
var DRAW = "http://localhost/api/display/draw";
var WIDTH = 72;
var GRACE_MS = 10000;
var POLL_MS = 500;

var settings = null;
var sent = {};          // element id -> what the Bar has, so only changes are redrawn
var mode = "";          // "track" or "message"
var busy = false;
var quitting = false;
var timer = null;
var lastReply = 0;
var playing = null;     // the track on screen
var changes = 0;
var COVERED_MS = 400;   // when the wipe hides everything (COVERED in anims.py)

// The Bar's fonts are ASCII. Keep accented letters readable.
var PLAIN = {
    "a": "àáâãäåā", "c": "çćč", "e": "èéêëēėę", "i": "ìíîïī", "n": "ñń", "o": "òóôõöøō",
    "s": "śš", "u": "ùúûüū", "y": "ýÿ", "z": "źżž", "A": "ÀÁÂÃÄÅ", "C": "ÇĆČ", "E": "ÈÉÊË",
    "I": "ÌÍÎÏ", "N": "Ñ", "O": "ÒÓÔÕÖØ", "U": "ÙÚÛÜ", "'": "‘’", "\"": "“”", "-": "–—"
};

function ascii(text) {
    var out = "";
    var s = String(text || "");
    for (var i = 0; i < s.length; i++) {
        var c = s.charAt(i);
        if (c >= " " && c <= "~") { out += c; continue; }
        var found = "?";
        for (var key in PLAIN) {
            if (PLAIN[key].indexOf(c) >= 0) { found = key; break; }
        }
        out += found;
    }
    return out || " ";
}

function text(id, value, font, y, color) {
    return { id: id, type: "text", text: ascii(value), font: font, x: 0, y: y, align: "top_left",
             color: color, width: WIDTH, scroll_rate: 900, scroll_start_delay: 1500,
             scroll_repeat_delay: 2000, z_index: 2 };
}

function trackElements(track) {
    var paused = track.state === "paused";
    var color = settings.artist_color || "#4CBAFF";
    if (color.length === 7) { color += "FF"; }
    var done = track.duration > 0 ? (track.positionMs || 0) / (track.duration * 1000) : 0;
    var filled = Math.max(0, Math.min(WIDTH - 1, Math.round(done * WIDTH)));
    return [
        // The shimmer runs the whole width; the mask hides what has not been played yet.
        { id: "bar", type: "animation", path: paused ? "paused.anim" : "shimmer.anim", loop: true,
          x: 0, y: 15, align: "top_left", z_index: 0 },
        { id: "rest", type: "rectangle", x: filled, y: 15, width: WIDTH - filled, height: 1,
          align: "top_left", fill: "solid", fill_colors: ["#282828FF"], border_width: 0, z_index: 1 },
        text("title", track.title, "normal", -1, paused ? "#808080FF" : "#FFFFFFFF"),
        text("artist", track.artist, "small", 7, paused ? "#606060FF" : color)
    ];
}

function wipe() {
    changes += 1;
    return { id: "wipe", type: "animation", path: "wipe" + (changes % 2) + ".anim", loop: false,
             x: 0, y: 0, align: "top_left", z_index: 10 };
}

// A new track arrives behind a wave: cover the screen, swap underneath, reveal.
function showTrack(track) {
    var key = track.id || track.title + "|" + track.artist;
    var changed = playing !== null && key !== playing && mode === "track";
    playing = key;
    if (!changed) { return show("track", trackElements(track)); }
    return show("track", [wipe()])
        .then(function () {
            return new Promise(function (done) { setTimeout(done, COVERED_MS); });
        })
        .then(function () {
            if (!quitting) { return show("track", trackElements(track)); }
        });
}

function messageElements(value, color) {
    return [{ id: "msg", type: "text", text: value, font: "small", x: 36, y: 8, align: "center",
              color: color }];
}

// Redraw only what changed, so that a moving progress line does not restart the scrolling.
function show(next, elements) {
    var changed = [];
    var clear = next !== mode;
    if (clear) { sent = {}; }
    if (next !== "track") { playing = null; }
    for (var i = 0; i < elements.length; i++) {
        elements[i].display = "front";
        var body = JSON.stringify(elements[i]);
        if (sent[elements[i].id] !== body) { changed.push(elements[i]); }
    }
    if (!changed.length) { return Promise.resolve(); }
    var post = function () {
        return fetch(DRAW, { method: "POST",
                             body: JSON.stringify({ application_name: APP, elements: changed }) })
            .then(function (res) {
                if (!res.ok) { return; }
                mode = next;
                for (var j = 0; j < changed.length; j++) {
                    sent[changed[j].id] = JSON.stringify(changed[j]);
                }
            });
    };
    if (!clear) { return post(); }
    return fetch(DRAW + "?application_name=" + APP, { method: "DELETE" }).then(post);
}

// The user's own track; one that is playing wins over one that is paused.
function pick(entries) {
    var best = null;
    for (var i = 0; i < entries.length; i++) {
        var e = entries[i];
        if (e.username !== settings.user) { continue; }
        if (e.state !== "paused") { return e; }
        best = best || e;
    }
    return best;
}

function url() {
    return settings.url.replace(/\/+$/, "") + "/rest/getNowPlaying?f=json&v=1.16.1&c=busybar" +
        "&u=" + encodeURIComponent(settings.user) + "&t=" + encodeURIComponent(settings.token) +
        "&s=" + encodeURIComponent(settings.salt);
}

function poll() {
    if (busy) { return; }
    busy = true;
    fetch(url())
        .then(function (res) {
            if (!res.ok) { throw new Error("status " + res.status); }
            return res.json();
        })
        .then(function (data) {
            var reply = data["subsonic-response"];
            lastReply = Date.now();
            if (quitting) { return null; }
            if (reply.status !== "ok") {
                return show("message", messageElements("bad login", "#FF8000FF"));
            }
            var track = pick((reply.nowPlaying && reply.nowPlaying.entry) || []);
            if (!track) { return show("message", messageElements("nothing playing", "#505050FF")); }
            return showTrack(track);
        })
        .catch(function () {
            if (quitting || Date.now() - lastReply < GRACE_MS) { return null; }
            return show("message", messageElements("no server", "#FF8000FF"));
        })
        .then(function () { busy = false; }, function () { busy = false; });
}

function start(doc) {
    if (quitting) { return null; }
    settings = doc.values;
    if (!settings.url || !settings.user || !settings.token || !settings.salt) {
        return show("message", messageElements("needs setup", "#FF8000FF"));
    }
    lastReply = Date.now();
    return show("message", messageElements("connecting...", "#FF8000FF")).then(function () {
        if (quitting) { return; }
        timer = setInterval(poll, POLL_MS);
        poll();
    });
}

// There is no exit call: the app closes once it has no timer or listener left.
var unbind = listen("input", function (event) {
    if (event.key === "back" && event.action === "short") {
        quitting = true;
        if (timer !== null) { clearInterval(timer); }
        setTimeout(unbind, 0);
    }
});
fetch("http://localhost/api/apps/settings?app_id=" + APP)
    .then(function (res) {
        if (!res.ok) { throw new Error("status " + res.status); }
        return res.json();
    })
    .then(start)
    .catch(function () { return show("message", messageElements("no settings", "#FF8000FF")); });
