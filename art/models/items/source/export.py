"""Item → .glb (песочница) и .obj + .mtl (Unity). Пишем файлы сами: точные нормали, общая текстура по относительному пути."""
import json
import os
import struct

import numpy as np

MATS = ('Items', 'ItemsGlow')  # второй — светящееся: пламя, угли, клинок


def soup(it, node, mat):
    """Треугольники узла с одним материалом: общие вершины слиты, если совпали место, нормаль и UV."""
    seen, P, N, T, I = {}, [], [], [], []
    for f, uvs, m, nd in it.F:
        if m != mat or nd != node:
            continue
        ids = []
        for i, t in zip(f, uvs):
            key = (*np.round(it.V[i], 4), *np.round(it.N[i], 2), *np.round(t, 5))
            if key not in seen:
                seen[key] = len(P)
                P.append(it.V[i])
                N.append(it.N[i])
                T.append(t)
            ids.append(seen[key])
        I += [k for j in range(1, len(ids) - 1) for k in (ids[0], ids[j], ids[j + 1])]
    return (np.array(P, np.float32), np.array(N, np.float32), np.array(T, np.float32), np.array(I, np.uint32)) if I else None


def glb(it, path, tex, glow=(1, 1, 1)):
    blob, views, acc = b'', [], []

    def put(a, kind, target, ctype, box=False):
        nonlocal blob
        blob += b'\0' * (-len(blob) % 4)
        views.append({'buffer': 0, 'byteOffset': len(blob), 'byteLength': a.nbytes, 'target': target})
        blob += a.tobytes()
        d = {'bufferView': len(views) - 1, 'componentType': ctype, 'count': a.size if kind == 'SCALAR' else len(a), 'type': kind}
        if box:
            d['min'], d['max'] = [float(q) for q in a.min(0)], [float(q) for q in a.max(0)]
        acc.append(d)
        return len(acc) - 1
    nodes, meshes, used = [{'name': it.name, 'children': []}], [], []
    for node, pivot in it.nodes.items():
        prims = []
        for m in (0, 1):
            s = soup(it, node, m)
            if s is None:
                continue
            if m not in used:
                used.append(m)
            P, N, T, I = s
            T = T * [1, -1] + [0, 1]  # glTF: v — сверху вниз
            idx = I.astype(np.uint16) if len(P) < 65536 else I
            prims.append({'attributes': {'POSITION': put((P - np.float32(pivot)).astype(np.float32), 'VEC3', 34962, 5126, True), 'NORMAL': put(N, 'VEC3', 34962, 5126),
                                         'TEXCOORD_0': put(T.astype(np.float32), 'VEC2', 34962, 5126)},
                          'indices': put(idx, 'SCALAR', 34963, 5123 if idx.dtype == np.uint16 else 5125), 'material': used.index(m)})
        if prims:
            meshes.append({'name': f'{it.name}_{node}', 'primitives': prims})
            n = {'name': node, 'mesh': len(meshes) - 1}
            if any(pivot):
                n['translation'] = [round(q, 5) for q in pivot]
            nodes[0]['children'].append(len(nodes))
            nodes.append(n)
    for name, p in it.points.items():
        nodes[0]['children'].append(len(nodes))
        nodes.append({'name': name, 'translation': [round(float(q), 5) for q in p]})
    mats = []
    for m in used:
        d = {'name': MATS[m], 'pbrMetallicRoughness': {'baseColorTexture': {'index': 0}, 'metallicFactor': 0, 'roughnessFactor': .85}}
        if m and any(glow):
            d['emissiveFactor'], d['emissiveTexture'] = [round(g, 4) for g in glow], {'index': 0}
        mats.append(d)
    doc = {'asset': {'version': '2.0', 'generator': 'art/models/items/source'}, 'scene': 0, 'scenes': [{'nodes': [0]}], 'nodes': nodes, 'meshes': meshes,
           'materials': mats, 'textures': [{'source': 0, 'sampler': 0}], 'images': [{'uri': tex}],
           'samplers': [{'magFilter': 9729, 'minFilter': 9987, 'wrapS': 33071, 'wrapT': 33071}], 'accessors': acc, 'bufferViews': views,
           'buffers': [{'byteLength': len(blob)}]}
    j = json.dumps(doc, separators=(',', ':'), ensure_ascii=False).encode()
    j += b' ' * (-len(j) % 4)
    blob += b'\0' * (-len(blob) % 4)
    with open(path, 'wb') as f:
        f.write(struct.pack('<III', 0x46546C67, 2, 28 + len(j) + len(blob)) + struct.pack('<II', len(j), 0x4E4F534A) + j + struct.pack('<II', len(blob), 0x004E4942) + blob)


def obj(it, path, tex, glow=(1, 1, 1)):
    base = os.path.splitext(os.path.basename(path))[0]
    out, off, used = [f'mtllib {base}.mtl'], 1, set()
    g = lambda q, n: f'{q:.{n}f}'.rstrip('0').rstrip('.') if q else '0'  # noqa: E731
    for node in it.nodes:
        first = True
        for m in (0, 1):
            s = soup(it, node, m)
            if s is None:
                continue
            if first:
                out.append(f'o {it.name}' + ('' if node == 'body' else f'_{node}'))
                first = False
            used.add(m)
            P, N, T, I = s
            out += ['v ' + ' '.join(g(q, 4) for q in p) for p in P.tolist()]
            out += ['vt ' + ' '.join(g(q, 5) for q in p) for p in T.tolist()]
            out += ['vn ' + ' '.join(g(q, 3) for q in p) for p in N.tolist()]
            out.append(f'usemtl {MATS[m]}')
            out += ['f ' + ' '.join(f'{i + off}/{i + off}/{i + off}' for i in t) for t in I.reshape(-1, 3).tolist()]
            off += len(P)
    with open(path, 'w', newline='\n') as f:
        f.write('\n'.join(out) + '\n')
    with open(os.path.splitext(path)[0] + '.mtl', 'w', newline='\n') as f:
        for m in sorted(used):
            f.write(f'newmtl {MATS[m]}\nKd 1 1 1\nKs 0 0 0\nNs 10\nmap_Kd {tex}\n')
            if m and any(glow):
                f.write(f'Ke {glow[0]:.3f} {glow[1]:.3f} {glow[2]:.3f}\nmap_Ke {tex}\n')
            f.write('\n')
