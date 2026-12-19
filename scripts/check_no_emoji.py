import sys
from pathlib import Path
ranges = [(0x1F000,0x1FAFF),(0x2190,0x21FF),(0x2300,0x23FF),(0x2460,0x24FF),(0x25A0,0x27BF),(0x2900,0x297F),(0x2B00,0x2BFF),(0xFE0F,0xFE0F),(0x200D,0x200D)]
hits = 0
for root in map(Path,sys.argv[1:] or ['ui']):
    for f in ([root] if root.is_file() else root.rglob('*')):
        if f.suffix not in {'.ts','.tsx','.css','.js','.json','.md','.html','.jsx'} or set(f.parts)&{'fixtures','target','dist','.git','node_modules'}: continue
        for n,line in enumerate(f.read_text(encoding='utf-8').splitlines(),1):
            for i,c in enumerate(line,1):
                if c != '→' and any(a<=ord(c)<=b for a,b in ranges):
                    print(f'{f}:{n}:{i} U+{ord(c):04X}')
                    hits+=1
sys.exit(int(bool(hits)))
