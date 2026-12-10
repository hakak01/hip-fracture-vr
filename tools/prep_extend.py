# Extend both legs below the end of the CT with a simple tapered lower leg and foot (not in the X-ray volume).
import sys, glob, numpy as np, nibabel as nib, scipy.ndimage as ndi
C = sys.argv[1]; SP = 1.5
im = nib.load(C + '/ct.nii.gz'); ct = np.asanyarray(im.dataobj).astype(np.int16)
nx, ny, nz = ct.shape
fr = np.asanyarray(nib.load(C + '/segmentations/femur_right.nii.gz').dataobj) > 0
knee_k = np.where(fr.any((0, 1)))[0].max()
ANKLE = (knee_k + 350 / SP) * SP - nz * SP   # ankle 350 mm below the distal femur, sole 70 mm lower
SOLE = ANKLE + 70.0
FOOT_ER = 20.0
n_ext = int(SOLE / SP) + 2
last = ct[:, :, -1]
lab, n = ndi.label(last > -500)
legs = [i for i in range(1, n + 1) if (lab == i).sum() > 500]
ext = np.full((nx, ny, n_ext), -1000, np.int16)
X, Y = np.meshgrid(np.arange(nx), np.arange(ny), indexing='ij')
for i in legs:
    leg = lab == i
    bone = leg & (last > 220)
    soft_hu = int(np.median(last[leg & (last > -200) & (last < 150)]))
    c = np.argwhere(leg).mean(0)
    ys = np.where(leg.any(0))[0]; ypost, yant = ys.min(), ys.max()
    for k in range(n_ext):
        d = (k + 1) * SP
        if d <= ANKLE:
            f = 1.0 - 0.28 * d / ANKLE
            src = ndi.map_coordinates(leg.astype(np.float32), [c[0] + (X - c[0]) / f, c[1] + (Y - c[1]) / f], order=1) > 0.5
            body = src | ndi.binary_dilation(bone, iterations=3)
            sl = np.where(body, soft_hu, -1000)
            sl[bone] = last[bone]
            ext[:, :, k] = np.where(body, sl, ext[:, :, k])
        else:
            u = SOLE - d                                         # height above the sole (mm)
            h_ankle = SOLE - ANKLE                               # 70 mm
            # dorsum height h(s) = 70 for s<70 mm, then down to 20 mm at the toes (s=230)
            s_max = 70 + (h_ankle - u) / (h_ankle - 20) * 160 if u > 20 else 230
            s_max = min(230.0, max(0.0, s_max))
            y0 = ypost - 5 / SP
            # foot turned out FOOT_ER degrees (relaxed supine position); lateral is -x for the right leg
            lat = -1.0 if c[0] < nx / 2 else 1.0
            fa = np.radians(FOOT_ER); fx_, fy_ = lat * np.sin(fa), np.cos(fa)
            dx, dy = (X - c[0]) * SP, (Y - y0) * SP
            s = dx * fx_ + dy * fy_                              # mm from back of heel, along the foot
            xl = (dx * fy_ - dy * fx_) / SP                      # across the foot (voxels)
            half_w = np.clip(30 + 15 * s / 230, 0, None)        # 60 mm heel -> 90 mm forefoot
            heel_round = np.sqrt(np.clip(1 - ((u - 35) / 38) ** 2, 0, 1))   # rounded heel pad
            xr = np.sqrt(np.clip(1 - (xl * SP / 30) ** 2, 0, 1))      # heel rounded side to side too
            body = (s >= (1 - heel_round * xr) * 25) & (s <= s_max) & (np.abs(xl) * SP <= half_w)
            inner = (s >= 15) & (s <= s_max - 12) & (np.abs(xl) * SP <= half_w - 12) & (u > 12) & (u < h_ankle - 8)
            sl = np.where(body, soft_hu, -1000); sl[inner] = 320
            ext[:, :, k] = np.where(body, sl, ext[:, :, k])
ct2 = np.concatenate([ct, ext], 2)
nib.save(nib.Nifti1Image(ct2, im.affine), C + '/ct.nii.gz')
for f in glob.glob(C + '/segmentations/*.nii.gz'):
    s = nib.load(f); a = np.asanyarray(s.dataobj)
    nib.save(nib.Nifti1Image(np.concatenate([a, np.zeros((nx, ny, n_ext), a.dtype)], 2), s.affine), f)
print('ankle/sole mm below end', round(ANKLE), round(SOLE), 'legs', len(legs), 'added slices', n_ext, 'new shape', ct2.shape)
