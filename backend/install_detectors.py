"""Install the pinned local inference artifacts without loading model code."""
import argparse
import hashlib
import json
import os
import time
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path


BACKEND = Path(__file__).resolve().parent
MODELS = json.loads((BACKEND / "detector-models.json").read_text(encoding="utf-8"))


def model_directory():
    return Path(os.getenv("TRUESCAN_MODEL_DIR", str(BACKEND.parent / ".truescan" / "models"))).resolve()


def checksum(file, spec):
    if "sha256" in spec:
        return hashlib.file_digest(file, "sha256").hexdigest() == spec["sha256"]
    # Hugging Face exposes Git blob IDs for its small, non-LFS objects.
    digest = hashlib.sha1(f"blob {spec['size']}\0".encode())
    while chunk := file.read(1024 * 1024):
        digest.update(chunk)
    return digest.hexdigest() == spec["git_oid"]


def valid(path, spec):
    if not path.is_file() or path.stat().st_size != spec["size"]:
        return False
    with path.open("rb") as source:
        return checksum(source, spec)


def install(spec, directory, verify_only):
    path = directory / spec["file"]
    if valid(path, spec):
        print(f"Verified {path.name}", flush=True)
        return
    if verify_only:
        raise ValueError(f"{path.name} is missing or failed its checksum.")
    directory.mkdir(parents=True, exist_ok=True)
    temp = directory / f".{path.name}.{os.getpid()}.part"
    url = f"https://huggingface.co/{spec['repo']}/resolve/{spec['revision']}/{spec['path']}?download=true"
    for attempt in range(3):
        try:
            request = urllib.request.Request(url, headers={"User-Agent": "TrueScan-ModelInstaller/1.0"})
            total = 0
            with urllib.request.urlopen(request, timeout=45) as response, temp.open("wb") as output:
                while chunk := response.read(1024 * 1024):
                    total += len(chunk)
                    if total > spec["size"]:
                        raise ValueError(f"{path.name} exceeded its declared size.")
                    output.write(chunk)
            if not valid(temp, spec):
                raise ValueError(f"{path.name} failed its checksum.")
            temp.replace(path)
            print(f"Installed and verified {path.name}", flush=True)
            return
        except (OSError, ValueError):
            if attempt == 2:
                raise
            time.sleep(2 ** attempt)
        finally:
            temp.unlink(missing_ok=True)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--verify", action="store_true", help="Check local files without downloading.")
    args = parser.parse_args()
    with ThreadPoolExecutor(max_workers=3) as executor:
        for future in [executor.submit(install, spec, model_directory(), args.verify) for spec in MODELS]:
            future.result()
