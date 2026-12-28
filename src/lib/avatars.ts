import { deleteDoc, doc, serverTimestamp, setDoc } from 'firebase/firestore';
import { db, OperationType, handleFirestoreError } from './firebase';
import { isSupportedImageFile } from './receipts';

export const PRESET_AVATAR_EMOJIS = [
  '🏠',
  '👨‍👩‍👧',
  '👤',
  '😊',
  '🌟',
  '🔑',
  '🌿',
  '☕',
  '🏡',
  '🐱',
];

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Fotoğraf yüklenemedi.'));
    img.src = src;
  });
}

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error('Dosya okunamadı.'));
    reader.readAsDataURL(file);
  });
}

export async function compressAvatarImage(file: File): Promise<string> {
  if (!isSupportedImageFile(file)) {
    throw new Error('Lütfen bir resim dosyası seçin.');
  }
  const raw = await readFileAsDataUrl(file);
  const img = await loadImage(raw);

  const size = 192;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas not supported.');

  // Center-crop square
  const srcW = img.naturalWidth || img.width;
  const srcH = img.naturalHeight || img.height;
  const minSide = Math.min(srcW, srcH);
  const sx = (srcW - minSide) / 2;
  const sy = (srcH - minSide) / 2;

  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, size, size);
  ctx.drawImage(img, sx, sy, minSide, minSide, 0, 0, size, size);

  let q = 0.82;
  let dataUrl = canvas.toDataURL('image/jpeg', q);
  while (dataUrl.length > 160000 && q > 0.35) {
    q -= 0.12;
    dataUrl = canvas.toDataURL('image/jpeg', q);
  }
  return dataUrl;
}

export async function saveMemberAvatarPhoto(
  uid: string,
  file: File
): Promise<string> {
  const avatarDataUrl = await compressAvatarImage(file);
  try {
    await setDoc(doc(db, 'memberAvatars', uid), {
      uid,
      avatarDataUrl,
      mimeType: 'image/jpeg',
      presetEmoji: '',
      updatedAt: serverTimestamp(),
    });
    return avatarDataUrl;
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `memberAvatars/${uid}`);
  }
}

export async function saveMemberAvatarEmoji(
  uid: string,
  presetEmoji: string
): Promise<void> {
  try {
    await setDoc(doc(db, 'memberAvatars', uid), {
      uid,
      avatarDataUrl: '',
      presetEmoji: presetEmoji.slice(0, 16),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `memberAvatars/${uid}`);
  }
}

export async function deleteMemberAvatar(uid: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'memberAvatars', uid));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `memberAvatars/${uid}`);
  }
}
