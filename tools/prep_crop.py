# Make a trainer case dir from the autoPET CT: crop z (L3 .. feet), clean table/contrast-free outside body.
import sys, os, numpy as np, nibabel as nib, scipy.ndimage as ndi
W = sys.argv[1]; C = sys.argv[2]
os.makedirs(C + '/segmentations', exist_ok=True)
im = nib.load(W + '/ct15.nii.gz'); ct = np.asanyarray(im.dataobj).astype(np.int16)
names = ["femur_left","femur_right","hip_left","hip_right","sacrum","vertebrae_S1","vertebrae_L5","vertebrae_L4","vertebrae_L3"]
segs = {n: np.asanyarray(nib.load(f'{W}/segmentations/{n}.nii.gz').dataobj).astype(np.uint8) for n in names}
# axis 2 runs superior->inferior or inferior->superior depending on affine sign
sz = np.sign(im.affine[2, 2])
fem = segs['femur_right'] > 0
ks = np.where(fem.any((0, 1)))[0]
# superior end of femur in array index
top = ks.max() if sz > 0 else ks.min()
print('femur k range', ks.min(), ks.max(), 'affine z sign', sz, 'shape', ct.shape)
up = int(260 / 1.5)  # keep 260 mm above the femoral head top
if sz > 0: k0, k1 = 0, min(ct.shape[2], top + up)
else: k0, k1 = max(0, top - up), ct.shape[2]
ct = ct[:, :, k0:k1]
for n in names: segs[n] = segs[n][:, :, k0:k1]
# body = largest connected part above -500 HU (drops the table)
small = ndi.binary_opening(ct > -500, iterations=1)
lab, n = ndi.label(small); sizes = ndi.sum(small, lab, range(1, n + 1))
keep = ndi.binary_dilation(lab == 1 + np.argmax(sizes), iterations=2)
for k in range(ct.shape[2]):
    b = ndi.binary_fill_holes((ct[:, :, k] > -500) & keep[:, :, k])
    ct[:, :, k][~b] = -1000
aff = im.affine.copy(); aff[:3, 3] = aff[:3, 3] + aff[:3, 2] * k0
nib.save(nib.Nifti1Image(ct, aff), C + '/ct.nii.gz')
for n in names: nib.save(nib.Nifti1Image(segs[n], aff), f'{C}/segmentations/{n}.nii.gz')
print('cropped', ct.shape, 'z length mm', ct.shape[2] * 1.5)
