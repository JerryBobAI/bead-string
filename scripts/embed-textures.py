#!/usr/bin/env python3
"""把外链 Textures/colormap.png 的 GLB 改为内嵌 data URL 贴图。

来源贴图取自 3d-hub kenney 缓存（各 kit 自带 colormap）。
只改 JSON chunk（images[].uri → data URL），BIN chunk 原样搬运；
JSON pad 用空格 0x20，BIN pad 用 0x00（GLTF 规范）。
2026-11-10：修复 5 个建筑 GLB 运行时贴图 404。
"""
import base64
import json
import struct
import sys
from pathlib import Path

KENNEY = Path.home() / "Projects/3d-hub/refs/kenney/3d"

# GLB 文件名 -> 来源 kit colormap
MAP = {
    "floor.glb": KENNEY / "mini-dungeon/Textures/colormap.png",
    "fence.glb": KENNEY / "mini-forest/Textures/colormap.png",
    "roof-gable.glb": KENNEY / "fantasy-town/Textures/colormap.png",
    "wall-doorway.glb": KENNEY / "castle/Textures/colormap.png",
    "wall-narrow-wood.glb": KENNEY / "castle/Textures/colormap.png",
}

def embed(path: Path, texture: Path) -> None:
    data = path.read_bytes()
    magic, version, total = struct.unpack_from("<4sII", data, 0)
    assert magic == b"glTF", f"{path}: 非 GLB"

    json_len = struct.unpack_from("<I", data, 12)[0]
    json_type = struct.unpack_from("<4s", data, 16)[0]
    assert json_type == b"JSON"
    js = json.loads(data[20 : 20 + json_len])
    bin_offset = 20 + json_len
    bin_len = struct.unpack_from("<I", data, bin_offset)[0]
    bin_type = struct.unpack_from("<4s", data, bin_offset + 4)[0]
    assert bin_type[:3] == b"BIN", f"{path}: 无 BIN chunk"
    bin_data = data[bin_offset + 8 : bin_offset + 8 + bin_len]

    png = texture.read_bytes()
    data_url = "data:image/png;base64," + base64.b64encode(png).decode()
    replaced = 0
    for img in js.get("images", []):
        if img.get("uri") == "Textures/colormap.png":
            img["uri"] = data_url
            replaced += 1
    if replaced == 0:
        print(f"  跳过 {path.name}: 无 colormap 引用")
        return

    new_json = json.dumps(js, separators=(",", ":")).encode()
    json_pad = (4 - len(new_json) % 4) % 4
    new_json += b" " * json_pad

    out = bytearray()
    out += struct.pack("<4sII", b"glTF", version, 12 + 8 + len(new_json) + 8 + len(bin_data))
    out += struct.pack("<I4s", len(new_json), b"JSON")
    out += new_json
    out += struct.pack("<I4s", len(bin_data), b"BIN\0")
    out += bin_data
    path.write_bytes(out)
    print(f"  {path.name}: 内嵌 {texture.parent.parent.name} colormap ({len(png)//1024}KB), {replaced} 处引用")

def main() -> None:
    root = Path(__file__).resolve().parent.parent / "public/assets/kenney"
    for name, tex in MAP.items():
        if not tex.exists():
            print(f"  缺来源贴图: {tex}", file=sys.stderr)
            sys.exit(1)
        embed(root / name, tex)

if __name__ == "__main__":
    main()
