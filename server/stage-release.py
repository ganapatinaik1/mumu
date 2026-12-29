"""Build a review directory from a read-only copy of the inspected server sources."""
import hashlib
from pathlib import Path
import shutil
import sys

base = Path(sys.argv[1]).resolve(strict=True)
out = Path(sys.argv[2]).resolve()
repo = Path(__file__).resolve().parent
if out.exists() or out.is_relative_to(base):
    raise SystemExit("Choose a new directory outside the source snapshot")
expected = {
    "index": "4bc4a46c84ab9391c700f4e31d24f47574bb517b9968de0db7dabb96e526513b",
    "db": "7bdd868906ca79b54a4f01064c2ce732b62f8d6512e7979b1fcabb4491b84144",
    "room": "0db577ccc33f91506e4ab7204ecc02612ce2841bbc72e071d06e09f84994065f",
    "middleware/auth": "9d2ff55e103f5f63bc5ebe151d379f713030235d44f8320f70a19e0e6facd5e9",
    "routes/auth": "6a0089be3af92435b880b8b8224b3225634cfc78c31d7cea3f922fac3f242aab",
    "routes/friends": "fe1d07341ea5b6cb9454d1261351c7510c5618290ccd4ce68b92f27548a47f26",
    "routes/catalog": "c614fd22ff23a0b1431d75d787ceb971071622658268c3d511ac36fcd38a1df5",
    "routes/users": "44f48cbe8aed96c7cc8b37e1b57f5706be99d817cd6fc9518e14731eb85f5ea2",
    "routes/sync": "8a28be08c8268c550cf45ea253a853f2bb24bbe701bb26ead49645968fd2243c",
}
for name, digest in expected.items():
    path = base / "src" / (name + ".ts")
    if hashlib.sha256(path.read_bytes()).hexdigest() != digest:
        raise SystemExit(f"Review drift in {path} before staging")
if (base / "src/routes/discovery.ts").exists():
    raise SystemExit("Discovery already exists, review before staging")
out.mkdir(mode=0o700)
shutil.copytree(base / "src", out / "src")
for file in ("package.json", "package-lock.json", "tsconfig.json"):
    shutil.copy2(base / file, out / file)
for name in ("room", "middleware/auth", "routes/users", "routes/friends", "routes/sync", "routes/discovery"):
    file = Path("src") / (name + ".ts")
    shutil.copy2(repo / file, out / file)
catalog = out / "src/routes/catalog.ts"
catalog.write_text("import discovery from './discovery.js';\n" + catalog.read_text() + "\nrouter.use(discovery);\n")
shutil.copy2(repo / "db/discovery.sql", out / "discovery.sql")
