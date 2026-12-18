"""
ตัดพื้นหลังรูปสินค้า → ครอปชิดตัวสินค้า → วางบนพื้นขาวสี่เหลี่ยมจัตุรัส

ติดตั้ง (ครั้งเดียว):
    pip install "rembg[cpu]" pillow
    (มีการ์ดจอ NVIDIA: pip install "rembg[gpu]" pillow)

ใช้งาน:
    python bg_white.py รูปเข้า/ รูปออก/
    python bg_white.py รูปเข้า/ รูปออก/ --model birefnet-general-lite --size 1200 --margin 0.08

ครั้งแรกจะโหลดโมเดลจาก GitHub อัตโนมัติ (isnet-general-use ประมาณ 180 MB)
"""
import argparse
from pathlib import Path

from PIL import Image, ImageOps
from rembg import new_session, remove

EXTS = {".jpg", ".jpeg", ".png", ".webp", ".heic"}


def process(img, session, size, margin, bg, alpha_cut):
    img = ImageOps.exif_transpose(img).convert("RGB")
    img.thumbnail((2000, 2000))                    # ย่อก่อน: เร็วขึ้นและใช้ RAM น้อยลง
    cut = remove(img, session=session)             # RGBA, พื้นหลังโปร่งใส

    # ครอปชิดตัวสินค้า (ไม่นับเศษโปร่งแสงจาง ๆ ที่ alpha ต่ำกว่า alpha_cut)
    box = cut.getchannel("A").point(lambda a: 255 if a > alpha_cut else 0).getbbox()
    if not box:
        return None                                # หาตัวสินค้าไม่เจอ
    cut = cut.crop(box)

    # วางกลางผืนสี่เหลี่ยมจัตุรัส เว้นขอบ margin
    w, h = cut.size
    side = int(max(w, h) * (1 + 2 * margin))
    canvas = Image.new("RGB", (side, side), bg)
    canvas.paste(cut, ((side - w) // 2, (side - h) // 2), cut)
    return canvas.resize((size, size), Image.LANCZOS) if size else canvas


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("src", type=Path, help="โฟลเดอร์รูปต้นฉบับ (หรือไฟล์เดียว)")
    ap.add_argument("dst", type=Path, help="โฟลเดอร์เก็บผลลัพธ์")
    ap.add_argument("--model", default="isnet-general-use",
                    help="isnet-general-use (ค่าเริ่มต้น) | birefnet-general-lite | u2net | birefnet-general (แม่นสุด ต้องใช้ RAM 8 GB+)")
    ap.add_argument("--size", type=int, default=1200, help="ขนาดรูปผลลัพธ์ (px), 0 = ไม่ย่อ")
    ap.add_argument("--margin", type=float, default=0.06, help="ขอบขาวรอบสินค้า (สัดส่วน)")
    ap.add_argument("--bg", default="white", help="สีพื้นหลัง เช่น white หรือ #f5f5f5")
    ap.add_argument("--alpha-cut", type=int, default=20, help="ตัดเศษจาง ๆ ตอนหาขอบครอป (0-255)")
    a = ap.parse_args()

    files = [a.src] if a.src.is_file() else sorted(p for p in a.src.iterdir() if p.suffix.lower() in EXTS)
    a.dst.mkdir(parents=True, exist_ok=True)
    session = new_session(a.model)

    for i, p in enumerate(files, 1):
        try:
            out = process(Image.open(p), session, a.size, a.margin, a.bg, a.alpha_cut)
            if out is None:
                print(f"[{i}/{len(files)}] ⚠ หาสินค้าไม่เจอ: {p.name}")
                continue
            out.save(a.dst / (p.stem + ".jpg"), quality=90)
            print(f"[{i}/{len(files)}] ✓ {p.name}")
        except Exception as e:
            print(f"[{i}/{len(files)}] ✗ {p.name}: {e}")


if __name__ == "__main__":
    main()
