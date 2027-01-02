"""Pack a fresh portable build and verify every archived byte before handoff."""
from pathlib import Path
from hashlib import sha256
from zipfile import ZipFile, ZIP_DEFLATED
import json
import re
import sys

def require(ok, message):
    if not ok:
        raise ValueError(message)

def digest(stream):
    h = sha256()
    for data in iter(lambda: stream.read(1024 * 1024), b''):
        h.update(data)
    return h.hexdigest()

def inventory(root, version):
    result, seen = {}, set()
    total = 0
    def visit(folder):
        nonlocal total
        for p in sorted(folder.iterdir()):
            name = p.relative_to(root).as_posix()
            key = name.casefold()
            require(key not in seen and p.name.casefold() != 'panedata', 'duplicate or profile')
            seen.add(key)
            require(not re.search(r'[<>:"|?*\\\x00-\x1f]|[ .]$|^(con|prn|aux|nul|com\d|lpt\d)(\.|$)', p.name, re.I), 'invalid Windows name')
            require(not p.is_symlink() and not p.is_junction(), 'linked entry')
            if p.is_dir():
                visit(p)
                continue
            stat = p.stat()
            require(p.is_file() and stat.st_nlink == 1, 'unsafe entry')
            total += stat.st_size
            require(total <= 1200*1024**2 and len(result) < 30000, 'updater size limit')
            with p.open('rb') as stream:
                result[name] = digest(stream)
    require(root.is_dir() and not root.is_symlink() and not root.is_junction(), 'invalid root')
    visit(root)
    require({'Pane-Next.exe','resources/portable.flag','resources/app/desktop/main.cjs'} <= result.keys()
            and 'resources/installed.flag' not in seen, 'wrong distribution')
    pkg = json.loads((root/'resources/app/package.json').read_text('utf-8'))
    require(pkg['version'] == version and pkg['name'] == 'pane-next' and pkg['main'] == 'desktop/main.cjs', 'wrong version')
    return result

def main():
    action, source, target = sys.argv[1:]
    root, output = Path(source), Path(target)
    version = json.loads(Path(__file__).with_name('package.json').read_text('utf-8'))['version']
    require(action in ('pack','verify') and not output.resolve().is_relative_to(root.resolve()), 'invalid arguments')
    expected = inventory(root, version)
    if action == 'pack':
        with ZipFile(output, 'x', ZIP_DEFLATED, compresslevel=6) as archive:
            for name in expected:
                archive.write(root/name, name)
    require(output.stat().st_size <= 350*1024**2, 'download limit')
    with ZipFile(output) as archive:
        require(sorted(archive.namelist()) == sorted(expected), 'archive file list mismatch')
        for entry in archive.infolist():
            with archive.open(entry) as stream:
                require(digest(stream) == expected[entry.filename], 'archive digest mismatch')
    print('Verified ZIP', len(expected), 'files')

if __name__ == '__main__':
    main()
