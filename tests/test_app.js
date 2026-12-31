// Runs the app's script against stand-ins for the Bar and Navidrome: node tests/test_app.js
const assert = require("assert");
const fs = require("fs");
const path = require("path");
const vm = require("vm");

const code = fs.readFileSync(path.join(__dirname, "../app/scripts/main.js"), "utf8");
const settings = { url: "http://navidrome:4533/", user: "me", token: "t", salt: "s", artist_color: "#4CBAFF" };
let entries = [];
let posts = [];
let tick;

const reply = (body) => Promise.resolve({ ok: true, json: () => Promise.resolve(body) });
vm.runInNewContext(code, {
    listen: () => () => {},
    setInterval: (f) => { tick = f; return 1; },
    clearInterval() {},
    setTimeout: (f) => setImmediate(f),
    fetch: (url, options) => {
        if (url.includes("/api/apps/settings")) { return reply({ values: settings }); }
        if (url.includes("getNowPlaying")) {
            assert(url.startsWith("http://navidrome:4533/rest/"), url);
            return reply({ "subsonic-response": { status: "ok", nowPlaying: { entry: entries } } });
        }
        posts.push(options.method === "POST" ? JSON.parse(options.body).elements : "clear");
        return reply({});
    }
});

async function settle() {
    for (let i = 0; i < 12; i++) { await new Promise((r) => setImmediate(r)); }
    const seen = posts.map((p) => p === "clear" ? p : p.map((e) => e.id).join("+"));
    const elements = [].concat(...posts.filter((p) => p !== "clear"));
    posts = [];
    return { seen, element: (id) => elements.find((e) => e.id === id) };
}

async function step(now) {
    entries = now;
    tick();
    return settle();
}

(async () => {
    const song = { username: "me", state: "playing", id: "1", title: "Café “One”", artist: "A",
                   positionMs: 100000, duration: 200 };
    await settle();

    let drawn = await step([{ ...song, username: "someone else" }, song]);
    assert.deepStrictEqual(drawn.seen, ["clear", "bar+rest+title+artist"]);
    assert.strictEqual(drawn.element("title").text, "Cafe \"One\"");
    assert.strictEqual(drawn.element("rest").x, 36);

    assert.deepStrictEqual((await step([song])).seen, []);
    assert.deepStrictEqual((await step([{ ...song, positionMs: 150000 }])).seen, ["rest"]);

    drawn = await step([{ ...song, positionMs: 150000, state: "paused" }]);
    assert.strictEqual(drawn.element("bar").path, "paused.anim");

    drawn = await step([{ ...song, id: "2", title: "Two" }]);
    assert.deepStrictEqual(drawn.seen, ["wipe", "bar+rest+title+artist"]);
    assert.strictEqual(drawn.element("title").text, "Two");

    assert.deepStrictEqual((await step([])).seen, ["clear", "msg"]);
    assert.deepStrictEqual((await step([song])).seen, ["clear", "bar+rest+title+artist"]);
    console.log("app: ok");
})().catch((error) => { console.error(error); process.exit(1); });
