import os
import sys
import zipfile

def make_zip(dist_dir, zip_path):
    os.makedirs(os.path.dirname(zip_path), exist_ok=True)
    with zipfile.ZipFile(zip_path, 'w', zipfile.ZIP_DEFLATED) as zipf:
        for root, dirs, files in os.walk(dist_dir):
            for file in files:
                file_path = os.path.join(root, file)
                arcname = os.path.relpath(file_path, dist_dir)
                zipf.write(file_path, arcname)
    size = os.path.getsize(zip_path)
    print(f"ZIP created successfully: {zip_path} ({size} bytes)")

if __name__ == "__main__":
    base = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
    dist = sys.argv[1] if len(sys.argv) > 1 else os.path.join(base, "dist", "chrome_extension")
    out = sys.argv[2] if len(sys.argv) > 2 else os.path.join(base, "BHRAMA_Chrome_Extension.zip")
    make_zip(dist, out)
