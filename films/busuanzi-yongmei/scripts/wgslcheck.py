# inline the shaders' #include "x" (engine: packages/engine/src/shaders; 'yongmei/…': this film's src/shaders) and validate with naga (~/.cargo/bin/naga)
#   python3 wgslcheck.py yongmei/painting.wgsl yongmei/bake.wgsl
import re, subprocess, sys, os, tempfile
REPO = os.path.abspath(os.path.join(os.path.dirname(__file__), '../../..'))
ENGINE = os.path.join(REPO, 'packages/engine/src/shaders')
FILM = os.path.join(REPO, 'films/busuanzi-yongmei/src/shaders')
def where(name):
    return os.path.join(FILM, name[len('yongmei/'):]) if name.startswith('yongmei/') else os.path.join(ENGINE, name)
def expand(path, seen):
    out = []
    for line in open(path):
        m = re.match(r'\s*#include\s+"([^"]+)"', line)
        if m:
            p = where(m.group(1))
            if p not in seen:
                seen.add(p)
                out.append(expand(p, seen))
        else:
            out.append(line)
    return ''.join(out)
for f in sys.argv[1:]:
    src = expand(where(f), set())
    with tempfile.NamedTemporaryFile('w', suffix='.wgsl', delete=False) as t:
        t.write(src)
    r = subprocess.run([os.path.expanduser('~/.cargo/bin/naga'), t.name], capture_output=True, text=True)
    print(f, 'OK' if r.returncode == 0 else 'FAIL')
    if r.returncode: print(r.stderr[-3000:] or r.stdout[-3000:])
    os.unlink(t.name)
