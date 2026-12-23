#!/usr/bin/env python3
"""An empty exFAT file system in an existing image file (tests/update.sh, case 89).

WSL has no mkfs.exfat by default. 512-byte sectors, 4 KiB clusters, the layout of the exFAT
specification: boot region and its copy, one FAT, then allocation bitmap, up-case table and root.
Usage: mkexfat.py <image>
"""
import os
import struct
import sys

SECTOR, SPC = 512, 8
FAT_AT, FAT_LEN = 128, 256
HEAP_AT = 384
EOC = 0xFFFFFFFF


def checksum(data, skip=()):
    c = 0
    for i, b in enumerate(data):
        if i not in skip:
            c = (((c & 1) << 31) | (c >> 1)) + b & 0xFFFFFFFF
    return c


def main():
    path = sys.argv[1]
    sectors = os.path.getsize(path) // SECTOR
    clusters = min((sectors - HEAP_AT) // SPC, FAT_LEN * SECTOR // 4 - 2)
    size = SPC * SECTOR
    bitmap_len = (clusters + 7) // 8
    bitmap_clusters = (bitmap_len + size - 1) // size
    upcase = b"".join(struct.pack("<H", ord(chr(c).upper())) for c in range(128)) + struct.pack("<HH", 0xFFFF, 0xFF80)
    up_at = 2 + bitmap_clusters
    root_at = up_at + 1
    used = bitmap_clusters + 2

    boot = bytearray(SECTOR)
    boot[0:11] = b"\xeb\x76\x90EXFAT   "
    struct.pack_into("<QQIIIIIIHHBBBBB", boot, 64, 0, sectors, FAT_AT, FAT_LEN, HEAP_AT, clusters, root_at,
                     0x12345678, 0x100, 0, 9, 3, 1, 0x80, 0)
    boot[510:512] = b"\x55\xaa"
    extended = bytearray(SECTOR)
    extended[510:512] = b"\x55\xaa"
    region = bytes(boot) + bytes(extended) * 8 + bytes(SECTOR) * 2
    region += struct.pack("<I", checksum(region, {106, 107, 112})) * (SECTOR // 4)

    fat = [0xFFFFFFF8, EOC]
    fat += [2 + i + 1 for i in range(bitmap_clusters - 1)] + [EOC, EOC, EOC]
    bitmap = bytearray(bitmap_len)
    for i in range(used):
        bitmap[i // 8] |= 1 << (i % 8)
    label = "MY CARD"
    root = struct.pack("<BB22s8x", 0x83, len(label), label.encode("utf-16-le"))
    root += struct.pack("<BB18xIQ", 0x81, 0, 2, bitmap_len)
    root += struct.pack("<B3xI12xIQ", 0x82, checksum(upcase), up_at, len(upcase))

    def at(cluster):
        return (HEAP_AT + (cluster - 2) * SPC) * SECTOR

    table = struct.pack("<%dI" % len(fat), *fat)
    with open(path, "r+b") as f:
        for offset, data in ((0, region), (12 * SECTOR, region), (FAT_AT * SECTOR, table), (at(2), bitmap),
                             (at(up_at), upcase), (at(root_at), root)):
            f.seek(offset)
            f.write(data)


main()
