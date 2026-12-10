# Straighten both legs of the PET-CT (knee cushion): extend each hip, then each knee, about the joint centres.
# Bone moves rigidly, soft tissue follows the nearest bone (lateral-viewer/tools/warp.py). Array mm frame:
# p = index * 1.5, +x left, +y anterior, +z inferior.
import os, sys, numpy as np, nibabel as nib, scipy.ndimage as ndi
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'lateral-viewer', 'tools'))
import warp
C = sys.argv[1]; SP = 1.5; Z3 = np.zeros(3)
im = nib.load(C + '/ct.nii.gz'); aff = im.affine
ct = np.asanyarray(im.dataobj).astype(np.float32)
S = {n: np.asanyarray(nib.load(f'{C}/segmentations/{n}.nii.gz').dataobj).astype(np.float32) for n in ('femur_right', 'femur_left')}
fixed_pel = np.zeros(ct.shape, bool)
for n in ("hip_left", "hip_right", "sacrum", "vertebrae_S1", "vertebrae_L5", "vertebrae_L4", "vertebrae_L3"):
    fixed_pel |= np.asanyarray(nib.load(f'{C}/segmentations/{n}.nii.gz').dataobj) > 0
mid = ct.shape[0] // 2
unit = warp.unit

def head_centre(fem):
    ks = np.where(fem.any((0, 1)))[0]; sub = fem.copy(); sub[:, :, ks.min() + 60:] = False
    xm = int(np.median(np.argwhere(sub)[:, 0]))
    if np.argwhere(fem)[:, 0].mean() > fem.shape[0] / 2: sub[xm:] = False
    else: sub[:xm] = False
    dt = ndi.distance_transform_edt(sub); c0 = np.array(np.unravel_index(np.argmax(dt), dt.shape), float)
    surf = np.argwhere(sub & ~ndi.binary_erosion(sub)).astype(float)
    pts = surf[np.linalg.norm(surf - c0, axis=1) < 1.4 * dt.max()]
    A = np.c_[2 * pts, np.ones(len(pts))]; sol = np.linalg.lstsq(A, (pts ** 2).sum(1), rcond=None)[0]
    return sol[:3] * SP

def knee_centre(fem):
    p = np.argwhere(fem) * SP; return p[p[:, 2] > p[:, 2].max() - 25].mean(0)

def leg_bones(side, fem_both):
    kz = int(knee_centre(S['femur_right'] > 0.5 if side == 'R' else S['femur_left'] > 0.5)[2] / SP) - 20
    m = np.zeros(ct.shape, bool); m[:, :, kz:] = ct[:, :, kz:] > 220
    m &= ~ndi.binary_dilation(fem_both, iterations=1)
    m = ndi.binary_opening(m, iterations=1)
    if side == 'R': m[mid:] = False
    else: m[:mid] = False
    lab, n = ndi.label(m); sz = ndi.sum(m, lab, range(1, n + 1))
    return np.isin(lab, 1 + np.where(sz * SP ** 3 > 1500)[0])

def rot_to(a, b):
    a, b = unit(a), unit(b); k = np.cross(a, b); s = np.linalg.norm(k)
    return warp.rotmat(k / s, np.arctan2(s, a @ b))

def apply(W, vols, orders, cvals):
    nx, ny, nz = ct.shape; outs = [np.empty_like(v) for v in vols]
    gx, gy = np.meshgrid(np.arange(nx) * SP, np.arange(ny) * SP, indexing='ij')
    for k0 in range(0, nz, 24):
        ks = np.arange(k0, min(nz, k0 + 24))
        P = np.stack(np.broadcast_arrays(gx[..., None], gy[..., None], ks[None, None] * SP), -1)
        I = [W(P)[..., i] / SP for i in range(3)]
        for v, o, order, cv in zip(vols, outs, orders, cvals):
            o[:, :, ks] = ndi.map_coordinates(v, I, order=order, cval=cv)
    return outs

def warp_all(R, centre, moving, fixed):
    global ct
    w = warp.weight_field(ct.shape, SP, Z3, moving, fixed, SP, Z3, centre, Z3, 0, 0.0)
    W = warp.LegWarp(R, centre, *w)
    ct, S['femur_right'], S['femur_left'] = apply(W, [ct, S['femur_right'], S['femur_left']], [1, 1, 1], [-1000, 0, 0])
    print('turned %.1f deg about %s' % (np.degrees(warp.axis_angle(R)[1]), centre.round(1)), flush=True)

for side, name, other in (('R', 'femur_right', 'femur_left'), ('L', 'femur_left', 'femur_right')):
    fem, fo = S[name] > 0.5, S[other] > 0.5
    hc, kc = head_centre(fem), knee_centre(fem)
    a = kc - hc; b = np.array([a[0], 0.03 * np.linalg.norm(a), a[2]])
    lb, lbo = leg_bones(side, fem | fo), leg_bones('L' if side == 'R' else 'R', fem | fo)
    warp_all(rot_to(a, b), hc, fem | lb, fixed_pel | fo | lbo)
for side, name, other in (('R', 'femur_right', 'femur_left'), ('L', 'femur_left', 'femur_right')):
    fem, fo = S[name] > 0.5, S[other] > 0.5
    hc, kc = head_centre(fem), knee_centre(fem)
    lb, lbo = leg_bones(side, fem | fo), leg_bones('L' if side == 'R' else 'R', fem | fo)
    # tibia axis from the biggest bone's centroid in each slice from 40 mm below the knee to the end
    cs = []
    for k in range(int(kc[2] / SP) + 27, ct.shape[2] - 2, 4):
        lab, n = ndi.label(lb[:, :, k])
        if n: i = 1 + np.argmax(ndi.sum(lb[:, :, k], lab, range(1, n + 1))); cs.append(np.r_[np.argwhere(lab == i).mean(0) * SP, k * SP])
    cs = np.array(cs); t = np.linalg.svd(cs - cs.mean(0), full_matrices=False)[2][0]; t = t if t[2] > 0 else -t
    warp_all(rot_to(t, kc - hc), kc, lb, fixed_pel | fem | fo | lbo)
# drop bottom slices where the straightened shins were cut off
area = [(ct[:, :, k] > -500).sum() for k in range(ct.shape[2])]
kref = int(knee_centre(S['femur_right'] > 0.5)[2] / SP) + 30
kend = ct.shape[2]
while area[kend - 1] < 0.9 * area[kref + 20]: kend -= 1
print('keep slices up to', kend, 'of', ct.shape[2])
nib.save(nib.Nifti1Image(np.round(ct[:, :, :kend]).astype(np.int16), aff), C + '/ct.nii.gz')
for n in S: nib.save(nib.Nifti1Image((S[n][:, :, :kend] > 0.5).astype(np.uint8), aff), f'{C}/segmentations/{n}.nii.gz')
for n in ("hip_left", "hip_right", "sacrum", "vertebrae_S1", "vertebrae_L5", "vertebrae_L4", "vertebrae_L3"):
    s = nib.load(f'{C}/segmentations/{n}.nii.gz'); nib.save(nib.Nifti1Image(np.asanyarray(s.dataobj)[:, :, :kend], aff), f'{C}/segmentations/{n}.nii.gz')
for side, name in (('R', 'femur_right'), ('L', 'femur_left')):
    f = S[name][:, :, :kend] > 0.5; print(side, 'head', head_centre(f).round(1), 'knee', knee_centre(f).round(1))
