"""Build both x64 portable archives from a production Vite build on Linux."""
from pathlib import Path
import hashlib
import shutil
import subprocess
import tarfile
import zipfile
import os

root = Path(__file__).resolve().parents[1]
os.chdir(root)
cache = root / "work" / "downloads"
cache.mkdir(exist_ok=True, parents=True)
release = root / "release"
release.mkdir(exist_ok=True)
version = "45.8.2"
pins = {
    "linux": ("fac4e412c83c71d4fe78c098aba46486db84e76e7511bce28dfe914ee2c737a3",
              "b836abe532912ae6c3388dbe713952af293a3d005fc9e4d34d52f14da99dda71"),
    "win32": ("995589212d0daceb6e37e828dcc565765c343aba9bf2b7acbc4f912c8b1be3b3",
              "2aa313be3585994d710197bc4196f5fcbb6a1469be1013b24d200e45d773592f")
}


def download(url, digest):
    dest = cache / url.split("/")[-1]
    if not dest.exists() or hashlib.sha256(dest.read_bytes()).hexdigest() != digest:
        subprocess.run(["curl", "-fLsS", "--retry", "3", url, "-o", dest], check=True)
    if hashlib.sha256(dest.read_bytes()).hexdigest() != digest:
        raise ValueError("Checksum mismatch " + url)
    return dest


def build(system):
    win = system == "win32"
    ext = ".exe" if win else ""
    name = "RadarStandard-" + ("Windows" if win else "Linux") + "-x64"
    out = release / name
    if out.exists():
        shutil.rmtree(out)
    out.mkdir()
    runtime, codec = pins[system]
    url = f"https://github.com/electron/electron/releases/download/v{version}/electron-v{version}-{system}-x64.zip"
    with zipfile.ZipFile(download(url, runtime)) as archive:
        archive.extractall(out)
        if not win:
            for item in archive.infolist():
                if not item.is_dir() and item.external_attr >> 16 & 0o111:
                    (out / item.filename).chmod(0o755)
    (out / ("electron" + ext)).rename(out / ("RadarStandard" + ext))
    resources = out / "resources"
    (resources / "default_app.asar").unlink(missing_ok=True)
    app = resources / "app"
    for directory in ("dist", "desktop"):
        shutil.copytree(directory, app / directory)
    shutil.copy("package.json", app)
    for package in ("fflate", "papaparse", "@e965/xlsx"):
        shutil.copy(Path("node_modules") / package / "LICENSE",
                    resources / ("LICENSE-" + package.split("/")[-1]))
    binary = "ffmpeg" + ext
    url = f"https://registry.npmjs.org/@ffmpeg-installer/{system}-x64/-/{system}-x64-4.1.0.tgz"
    with tarfile.open(download(url, codec)) as archive:
        (resources / binary).write_bytes(archive.extractfile("package/" + binary).read())
        (resources / "ffmpeg-package.json").write_bytes(archive.extractfile("package/package.json").read())
    (resources / binary).chmod(0o755)
    shutil.copy("/usr/share/common-licenses/GPL-3", resources / "LICENSE-FFmpeg")
    shutil.copy("docs/desktop.md", out / "README.md")
    suffix = ".zip" if win else ".tar.gz"
    dest = release / (name + suffix)
    dest.unlink(missing_ok=True)
    if win:
        subprocess.run(["zip", "-q", "-1", "-r", dest, name], cwd=release, check=True)
    else:
        subprocess.run(["tar", "-czf", dest, name], cwd=release, check=True,
                       env={**os.environ, "GZIP": "-1"})
    print(dest, hashlib.sha256(dest.read_bytes()).hexdigest())


subprocess.run(["node", "scripts/example.mjs"], check=True)
for platform in pins:
    build(platform)
