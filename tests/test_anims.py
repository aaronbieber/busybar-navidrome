import os
import struct
import sys
import unittest

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))
import anims


class AnimTest(unittest.TestCase):
    def test_file_layout(self):
        for frames, height, color_format, depth in (
                (anims.shimmer(), 1, 0, 3), (anims.wipe(), 16, 2, 4)):
            data = anims.encode(frames, height)
            head = struct.unpack_from(anims.HEADER, data)
            self.assertEqual(head[:6], (b"bicycle1", 0, 72, height, color_format, 0))
            table, chunk, _, count = head[-4:]
            self.assertEqual(count, len(frames))
            self.assertEqual(len(data), struct.calcsize(anims.HEADER) + table + chunk)
            self.assertEqual(chunk, count * (5 + 72 * height * depth))

    def test_wipe_hides_the_swap_and_ends_clear(self):
        frames = anims.wipe()
        swap = int(anims.COVERED * anims.FPS)
        self.assertTrue(all(p[3] == 255 for p in frames[swap]))
        self.assertFalse(any(p[3] for p in frames[-1]))

    def test_app_swaps_when_covered(self):
        with open(os.path.join(os.path.dirname(__file__), "../app/scripts/main.js")) as f:
            self.assertIn("var COVERED_MS = %d;" % (anims.COVERED * 1000), f.read())


if __name__ == "__main__":
    unittest.main()
