// What Navidrome is playing: title, artist and a progress line. Press Back to quit.
var APP = "app.local.navidrome";
var DRAW = "http://localhost/api/display/draw";
var WIDTH = 72;
var GRACE_MS = 10000;
var POLL_MS = 500;
var SCROLL_RATE = 900;  // pixels per minute

// Width in pixels of each character from " " to "~" (as its code minus 48), from the Bar's fonts.
var WIDTHS = {
    condensed: "53466872334634455555555555234646866666666456586666666668666353654555555554454655554555666554346",
    small: "22464552334423234344444444234444555555555245465555554546444333444444443442342644443434464444245"
};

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
    // Navidrome joins several artists with a bullet.
    var s = String(text || "").replace(/ \u2022 /g, ", ");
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
             color: color, width: WIDTH, scroll_rate: SCROLL_RATE, z_index: 2 };
}

function textWidth(value, font) {
    var total = 0;
    for (var i = 0; i < value.length; i++) { total += WIDTHS[font].charCodeAt(value.charCodeAt(i) - 32) - 48; }
    return total;
}

// Fades the last five pixels of a line that scrolls; clear when the line fits. The steps are
// uneven because the LEDs look brighter than their numbers: white comes out as 190, 128, 64, 28, 12.
var FADE = ["41", "7F", "BF", "E3", "F3"];

function fade(id, line, y, height) {
    var scrolls = textWidth(line.text, line.font) > WIDTH;
    return FADE.map(function (alpha, i) {
        return { id: id + i, type: "rectangle", x: WIDTH - FADE.length + i, y: y, width: 1,
                 height: height, align: "top_left", fill: "solid",
                 fill_colors: [scrolls ? "#000000" + alpha : "#00000000"], border_width: 0, z_index: 3 };
    });
}

// A loop covers the text plus three spaces. When both lines scroll, the shorter one rests longer,
// so that both loops are the same length and always start together.
function syncScroll(lines, pause) {
    for (var k = 0; k < lines.length; k++) {
        lines[k].scroll_start_delay = pause;
        lines[k].scroll_repeat_delay = pause;
    }
    var distances = [];
    for (var i = 0; i < lines.length; i++) {
        var width = textWidth(lines[i].text, lines[i].font);
        if (width <= WIDTH) { return; }
        distances.push(width + 3 * textWidth(" ", lines[i].font));
    }
    var longest = Math.max.apply(Math, distances);
    for (var j = 0; j < lines.length; j++) {
        lines[j].scroll_repeat_delay = pause +
            Math.round((longest - distances[j]) * 60000 / SCROLL_RATE);
    }
}

function trackElements(track) {
    var paused = track.state === "paused";
    var pause = (settings.scroll_pause || 4) * 1000;  // before scrolling and between loops
    var color = settings.artist_color || "#4CBAFF";
    if (color.length === 7) { color += "FF"; }
    var done = track.duration > 0 ? (track.positionMs || 0) / (track.duration * 1000) : 0;
    var filled = Math.max(0, Math.min(WIDTH - 1, Math.round(done * WIDTH)));
    var title = text("title", track.title, "condensed", -1, paused ? "#808080FF" : "#FFFFFFFF");
    var artist = text("artist", track.artist, "small", 7, paused ? "#606060FF" : color);
    syncScroll([title, artist], pause);
    return [
        // The shimmer runs the whole width; the mask hides what has not been played yet.
        { id: "bar", type: "animation", path: paused ? "paused.anim" : "shimmer.anim", loop: true,
          x: 0, y: 15, align: "top_left", z_index: 0 },
        { id: "rest", type: "rectangle", x: filled, y: 15, width: WIDTH - filled, height: 1,
          align: "top_left", fill: "solid", fill_colors: ["#282828FF"], border_width: 0, z_index: 1 },
        title,
        artist
    ].concat(fade("title-fade", title, 0, 8), fade("artist-fade", artist, 8, 7));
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
