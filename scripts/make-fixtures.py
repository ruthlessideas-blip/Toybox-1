"""Regenerates test/fixtures. Needs: ffmpeg, and pip install pillow pillow-heif piexif

The pictures are drawn, not photographed, but the containers and EXIF are real. "ios26" files get
the oversized ftyp box that newer iPhones write, which is what makes exifr miss their metadata.
"""
import io, math, struct, subprocess, tempfile
from pathlib import Path
import piexif, pillow_heif
from PIL import Image, ImageDraw, ImageFilter

OUT = Path(__file__).parent.parent / "test" / "fixtures"
ALFAMA, BELEM, SINTRA = (38.7120, -9.1300), (38.6916, -9.2160), (38.7876, -9.3906)

def scene(seed, sky, land, size):
    w, h = size
    img = Image.new("RGB", size)
    d = ImageDraw.Draw(img)
    for y in range(h):
        t = min(1, y / (h * 0.7))
        d.line([(0, y), (w, y)], fill=tuple(int(a + (b - a) * t) for a, b in zip(*sky)))
    r = h // 11
    cx, cy = int(w * (0.25 + 0.13 * (seed % 5))), int(h * 0.33)
    d.ellipse([cx - r, cy - r, cx + r, cy + r], fill=(255, 240, 200))
    img = img.filter(ImageFilter.GaussianBlur(3)); d = ImageDraw.Draw(img)
    for layer in range(4):
        base, k = h * (0.52 + 0.12 * layer), 1 - 0.22 * layer
        pts = [(x, base + h * 0.05 * math.sin(x / w * (5 + layer * 2) + seed * 1.7 + layer)
                 + h * 0.02 * math.sin(x / w * 23 + seed * layer)) for x in range(0, w + 8, 8)]
        d.polygon([(0, h), *pts, (w, h)], fill=tuple(int(c * k) for c in land))
    return img

def dms(v):
    v = abs(v); deg = int(v); m = int((v - deg) * 60); s = round(((v - deg) * 60 - m) * 6000)
    return ((deg, 1), (m, 1), (s, 100))

def exif(when, gps, orientation=1):
    data = {"0th": {piexif.ImageIFD.Make: "Apple", piexif.ImageIFD.Orientation: orientation}, "Exif": {}, "GPS": {}}
    data["Exif"][piexif.ExifIFD.DateTimeOriginal] = when
    if gps:
        G = piexif.GPSIFD
        data["GPS"] = {G.GPSLatitudeRef: "N", G.GPSLatitude: dms(gps[0]), G.GPSLongitudeRef: "W", G.GPSLongitude: dms(gps[1])}
    return piexif.dump(data)

def widen_ftyp(b):
    """Grow ftyp to 52 bytes and shift every absolute iloc offset to match."""
    size = struct.unpack(">I", b[:4])[0]
    extra = b"heixMiHAMiHBMiHEMiPrmiafheictmap"[: 52 - size]
    grow = len(extra)
    assert size + grow == 52, size
    out = bytearray(struct.pack(">I", 52) + b[4:size] + extra + b[size:])
    p = out.index(b"iloc") + 4
    version = out[p]; p += 4
    assert version in (0, 1)
    off_size, len_size, base_size = out[p] >> 4, out[p] & 15, out[p + 1] >> 4
    idx_size = out[p + 1] & 15 if version else 0
    p += 2; n = struct.unpack(">H", out[p:p + 2])[0]; p += 2
    for _ in range(n):
        p += 2; method = 0
        if version: method = out[p + 1] & 15; p += 2
        p += 2 + base_size
        extents = struct.unpack(">H", out[p:p + 2])[0]; p += 2
        for _ in range(extents):
            p += idx_size
            if method == 0:
                v = int.from_bytes(out[p:p + off_size], "big") + grow
                out[p:p + off_size] = v.to_bytes(off_size, "big")
            p += off_size + len_size
    return bytes(out)

DAWN, NOON, DUSK, NIGHT = ((90, 110, 170), (255, 190, 150)), ((60, 140, 215), (200, 230, 245)), ((70, 40, 110), (250, 130, 80)), ((12, 18, 50), (60, 70, 120))
TILE, SEA, PINE = (190, 95, 60), (40, 120, 140), (60, 110, 70)
SHOTS = [
    ("01-alfama.jpg", DAWN, TILE, "2026:07:14 09:05:00", ALFAMA),
    ("02-alfama.heic", DAWN, TILE, "2026:07:14 09:31:00", ALFAMA),
    ("03-alfama-ios26.heic", NOON, TILE, "2026:07:14 10:02:00", ALFAMA),
    ("04-belem-ios26.heic", NOON, SEA, "2026:07:14 10:55:00", BELEM),       # under 90 min, but 8 km away
    ("05-belem-portrait.jpg", NOON, SEA, "2026:07:14 11:20:00", BELEM),     # rotated by EXIF orientation
    ("06-belem-dinner.jpg", DUSK, SEA, "2026:07:14 20:10:00", BELEM),       # same place, 9 hours later
    ("07-belem-dinner-nogps.jpg", NIGHT, SEA, "2026:07:14 20:40:00", None), # joins dinner by time alone
    ("08-sintra.heic", DAWN, PINE, "2026:07:15 08:45:00", SINTRA),
    ("09-sintra.jpg", NOON, PINE, "2026:07:15 09:30:00", SINTRA),
    ("10-texted-stripped.jpg", DUSK, PINE, None, None),
]

def video(name, seed, sky, land, size, codec, tags):
    """A slow pan with a quiet tone, tagged the way phones tag their clips."""
    w, h = size
    with tempfile.TemporaryDirectory() as tmp:
        still = Path(tmp) / "still.png"
        scene(seed, sky, land, (w + 240, h)).save(still)
        meta = [arg for key, value in tags.items() for arg in ("-metadata", f"{key}={value}")]
        subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-loop", "1", "-framerate", "30", "-i", still,
            "-f", "lavfi", "-i", "sine=frequency=330", "-t", "4", "-vf", f"crop={w}:{h}:x='60*t':y=0", *codec,
            "-pix_fmt", "yuv420p", "-c:a", "aac", "-b:a", "64k", 
            # Android stores its location in the "©xyz" atom, which ffmpeg only writes in this mode.
            *(["-movflags", "use_metadata_tags"] if name.endswith("mov") else ["-f", "mov"]), *meta, OUT / name], check=True)

def apple(when, gps):
    return {"com.apple.quicktime.creationdate": when,
            "com.apple.quicktime.location.ISO6709": f"{gps[0]:+08.4f}{gps[1]:+09.4f}+010.000/"}

if __name__ == "__main__":
    OUT.mkdir(parents=True, exist_ok=True)
    for i, (name, sky, land, when, gps) in enumerate(SHOTS):
        portrait = "portrait" in name
        img = scene(i, sky, land, (1512, 2016) if portrait else (2016, 1512))
        if portrait: img = img.transpose(Image.Transpose.ROTATE_90)  # stored sideways, like a phone does
        meta = exif(when, gps, 6 if portrait else 1) if when else b""
        if name.endswith(".heic"):
            buf = io.BytesIO()
            pillow_heif.from_pillow(img).save(buf, quality=70, exif=meta)
            data = buf.getvalue()
            if "ios26" in name: data = widen_ftyp(data)
            (OUT / name).write_bytes(data)
        else:
            img.save(OUT / name, quality=80, **({"exif": meta} if meta else {}))
    video("11-belem-dinner-iphone.mov", 5, DUSK, SEA, (1920, 1080), ["-c:v", "libx264", "-crf", "20"],
          apple("2026-07-14T20:25:00+0100", BELEM))
    # HEVC: the default on iPhones, and not decodable in many desktop browsers.
    video("12-sintra-iphone-hevc.mov", 8, NOON, PINE, (1280, 720), ["-c:v", "libx265", "-tag:v", "hvc1", "-x265-params", "log-level=error"],
          apple("2026-07-15T09:10:00+0100", SINTRA))
    video("13-android.mp4", 9, NIGHT, TILE, (640, 360), ["-c:v", "libx264"],
          {"creation_time": "2026-07-16T21:00:00Z", "location": "+35.6800+139.7700/"})
