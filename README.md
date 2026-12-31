# busybar-navidrome

A "now playing" app for the [BUSY Bar](https://busy.app): the title, artist and progress of the track
you are listening to on your [Navidrome](https://www.navidrome.org) server.

![The screen: a track title, its artist, and the progress line](docs/screen.png)

- **Title and artist**, scrolling when they are too long for the screen, with a fade
  at the right edge.
- **A progress line** along the bottom, with a glint running along the played part.
- **A transition** when the track changes: a wave sweeps across the screen and leaves sparks behind.
- **Paused:** everything dims and the glint stops. **Nothing playing:** the screen says so.

The app runs on the Bar and asks Navidrome directly twice a second. There is no other service to run.

## Requirements

- A BUSY Bar on Wi-Fi (developed on firmware 1.6.2).
- A Navidrome server the Bar can reach (developed on 0.66.0).
- A music player that reports playback to Navidrome. Pause and position need a player that uses the
  OpenSubsonic `reportPlayback` call; tested with [Feishin](https://github.com/jeffvli/feishin).
- To install: a computer with `python3`, `curl` and `tar` that can reach the Bar.

## Installation

With the Bar connected by USB:

```sh
./build.sh          # packages and installs the app
python3 login.py    # asks for your Navidrome URL, user and password
```

Then choose **Now Playing** on the Bar and press **Start**. Press Back to leave it.

Give `login.py` an address that both this computer and the Bar can reach, such as
`http://192.168.1.10:4533`. To use Wi-Fi in place of USB, pass the Bar's address to both commands:
`./build.sh <bar-address>` and `python3 login.py <bar-address>`. Neither sends a Bar API password.

## Settings

Edit them in the Bar's web interface, under **Apps**. The app reads them when it starts.

| Setting | Meaning |
|---|---|
| Navidrome URL | The server, as the Bar reaches it |
| User | Whose playback to show |
| Token, Salt | Set by `login.py` |
| Artist color | Color of the artist's name |
| Scroll pause (s) | How long long lines rest before scrolling and between loops (default 4) |

The progress line and transition are drawn when the app is built. To change their colors or timing, edit
`anims.py` and run `./build.sh` again. If you change `COVERED` there, change `COVERED_MS` in
`app/scripts/main.js` to match.

## Security

- `login.py` stores a salted MD5 token, not your password. That token still logs in to Navidrome's API,
  so treat it as a password. Consider whether a separate Navidrome user suits you.
- Anyone who can use the Bar's API can likely read the app's settings. Set a password for the Bar's
  Wi-Fi API.
- Over an `http://` URL, the token crosses your network unencrypted.

## Troubleshooting

| The screen says | Cause |
|---|---|
| `needs setup` | Run `login.py` |
| `bad login` | Wrong token or salt; run `login.py` again |
| `no server` | The Bar cannot reach the URL |
| `nothing playing` | Nothing is playing for that user, or your player does not report it |

Text is shown in ASCII, because the Bar's fonts have nothing else. Common accented letters lose their
accents; other characters show as `?`. Several artists are separated with commas.

## Development

```sh
python3 -m unittest discover tests    # the animation files
node tests/test_app.js                # the app, against stand-ins for the Bar and Navidrome
```

The app is plain JavaScript for the Bar's engine. `anims.py` writes the Bar's `.anim` format, described in
the [firmware source](https://github.com/busy-app/busybar-firmware/blob/dev/lib/anim_file/anim_file_format.h);
with color format 2 (BGRA) an animation can be partly transparent.

## Credits

- The layout follows [Busify](https://github.com/x7443/busify), a Spotify app for the BUSY Bar.
- The app icon is a small rendering of the Navidrome logo, which belongs to the Navidrome project.

## License

[MIT](LICENSE). The Navidrome logo is not covered by it. Not affiliated with Navidrome or the makers of
the BUSY Bar.
