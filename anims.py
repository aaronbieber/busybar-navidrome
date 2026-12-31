#!/usr/bin/env python3
"""The progress line and track-change animations, as BUSY Bar .anim files.

Format: lib/anim_file/anim_file_format.h in busy-app/busybar-firmware; frames are
stored whole, as raw BGR, or BGRA where they let the screen show through. Usage: anims.py OUTPUT_DIR
"""
import random
import struct
import sys

W, H, FPS = 72, 16, 20
COVERED = 0.4          # seconds until the wipe hides everything; main.js swaps the text then
HEADER = "<8sBBBBHHBxIIII"
BASE, GLINT, PAUSED = (0, 200, 60), (220, 255, 225), (96, 96, 96)


def shimmer():
    """A soft glint runs along the line, then rests: the Tallybar BUSY effect."""
    frames = []
    for n in range(48):
        head = -8 + n * 2.5
        frame = []
        for x in range(W):
            near = max(0.0, 1 - abs(x - head) / 7)
            frame.append(tuple(round(a + (b - a) * near * 0.9) for a, b in zip(BASE, GLINT)))
        frames.append(frame)
    return frames


def wipe():
    """A slanted wave covers the screen, then leaves it, throwing sparks. RGBA."""
    into, hold, out, life = int(COVERED * FPS), 4, 9, 10
    lean = 0.6                       # how far the top of the edge leads the bottom
    span = W + H * lean + 4
    blur = 14                        # how far the dithered smear reaches from each edge
    bayer = (0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5)
    rng = random.Random(7)           # the same sparks every build

    def back_of(n):
        return (span + blur) * max(0, n - into - hold + 1) / out   # the smear leaves too

    sparks = []                      # x, y, the frame it lights, its color
    for i in range(26):
        sx = min(W - 1, int((i + rng.random()) * W / 26))
        sy = rng.randrange(1, H - 1)
        passed = next(n for n in range(into + hold + out + 1)
                      if back_of(n) > sx + (H - 1 - sy) * lean)
        sparks.append((sx, sy, passed + rng.randrange(0, 3),
                       rng.choice([(255, 255, 255), (255, 225, 80), (120, 255, 160), (120, 200, 255)])))

    frames = []
    for n in range(into + hold + out + life + 3):
        front = span * min(1.0, (n + 1) / into)
        back = back_of(n)
        frame = []
        for y in range(H):
            for x in range(W):
                at = x + (H - 1 - y) * lean
                pixel = (0, 0, 0, 0)
                # Solid between the edges; outside them, fewer and fewer pixels, for blur.
                beyond = max(at - front, back - at, 0)
                streak = (y * 5) % 7 - 3     # rows reach different distances, like a smear
                density = 1 - beyond / max(1.0, blur + streak) if beyond else 1.0
                if density * 16 > bayer[(y % 4) * 4 + x % 4] + 0.5:
                    t = x / (W - 1)          # green on the left to blue on the right
                    color = [round(a + (b - a) * t) for a, b in zip((0, 200, 60), (30, 130, 255))]
                    edge = min(front - at, at - back if back else 99)
                    glow = 0.25 if beyond else max(0.0, 1 - edge / 5) * 0.7
                    pixel = tuple(round(c + (255 - c) * glow) for c in color) + (255,)
                for sx, sy, born, color in sparks:
                    age = n - born
                    if not 0 <= age < life:
                        continue
                    # A star: it opens to arms two pixels long, then shrinks and fades.
                    reach = (1, 2, 2, 2, 2, 1, 1, 1, 0, 0)[age]
                    dx, dy = abs(x - sx), abs(y - sy)
                    if dx + dy <= reach and (dx == 0 or dy == 0):
                        fade = 255 if age < 6 else 255 - (age - 5) * 45
                        core = (255, 255, 255) if dx + dy == 0 else color
                        pixel = core + (fade if dx + dy < 2 else fade * 2 // 3,)
                frame.append(pixel)
        frames.append(frame)
    frames[-1] = [(0, 0, 0, 0)] * (W * H)     # held afterwards, so it must be clear
    return frames


def encode(frames, height=1):
    alpha = len(frames[0][0]) == 4
    size = W * height * (4 if alpha else 3)
    records = [struct.pack("<BHH", 0x10, 0, size)
               + bytes(c for p in f for c in (p[2], p[1], p[0]) + p[3:]) for f in frames]
    names = [("default", 0, len(frames) - 1), ("loop", 0, len(frames) - 1)]
    first = struct.calcsize(HEADER) + sum(12 + len(n) + 1 for n, _, _ in names)
    table = b"".join(struct.pack("<III", start, end, first + sum(map(len, records[:start])))
                     + name.encode() + b"\0" for name, start, end in names)
    header = struct.pack(HEADER, b"bicycle1", 0, W, height, 2 if alpha else 0, 0, size, FPS, len(table),
                         sum(map(len, records)), len(names), len(frames))
    return header + table + b"".join(records)


if __name__ == "__main__":
    for name, frames in (("shimmer", shimmer()), ("paused", [[PAUSED] * W])):
        with open("%s/%s.anim" % (sys.argv[1], name), "wb") as out:
            out.write(encode(frames))
    for name in ("wipe0", "wipe1"):   # the same: the Bar only restarts when the path changes
        with open("%s/%s.anim" % (sys.argv[1], name), "wb") as out:
            out.write(encode(wipe(), H))
