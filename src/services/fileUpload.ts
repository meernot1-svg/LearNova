import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  serverTimestamp,
  setDoc,
} from 'firebase/firestore';
import { getDownloadURL, ref, uploadBytesResumable } from 'firebase/storage';
import firebaseConfig from '../../firebase-applet-config.json';
import {
  auth,
  db,
  handleFirestoreError,
  OperationType,
  storage,
} from '../lib/firebase';

export const MAX_FIREBASE_STORAGE_BYTES = 50 * 1024 * 1024;
export const MAX_FIRESTORE_FILE_BYTES = 12 * 1024 * 1024;
const CHUNK_BINARY_BYTES = 500 * 1024; // 500 KB raw -> ~667 KB base64 (< 750k chars rule limit)
const STORED_FILE_URL_PREFIX = 'https://learnova.app/stored-files/';

let cachedStorageCheck: { available: boolean; checkedAt: number } | null = null;

export function extractStoredFileId(url: string): string | null {
  const match = url.trim().match(/^https?:\/\/[^/]+\/stored-files\/([a-zA-Z0-9_-]+)\/?$/);
  return match ? match[1] : null;
}

export async function isFirebaseStorageAvailable(): Promise<boolean> {
  if (
    cachedStorageCheck &&
    Date.now() - cachedStorageCheck.checkedAt < 2 * 60 * 1000
  ) {
    return cachedStorageCheck.available;
  }

  const bucket = firebaseConfig.storageBucket?.trim();
  if (!bucket) {
    cachedStorageCheck = { available: false, checkedAt: Date.now() };
    return false;
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 2500);
  try {
    const res = await fetch(
      `https://firebasestorage.googleapis.com/v0/b/${encodeURIComponent(bucket)}/o`,
      { method: 'GET', signal: controller.signal }
    );
    const available = res.status !== 404;
    cachedStorageCheck = { available, checkedAt: Date.now() };
    return available;
  } catch {
    cachedStorageCheck = { available: false, checkedAt: Date.now() };
    return false;
  } finally {
    clearTimeout(timer);
  }
}

function arrayBufferToBase64(bytes: Uint8Array): string {
  const sliceSize = 0x8000;
  let binary = '';
  for (let i = 0; i < bytes.length; i += sliceSize) {
    const sub = bytes.subarray(i, Math.min(i + sliceSize, bytes.length));
    binary += String.fromCharCode.apply(null, Array.from(sub));
  }
  return btoa(binary);
}

function base64ToUint8Array(base64: string): Uint8Array<ArrayBuffer> {
  const binary = atob(base64);
  const buffer = new ArrayBuffer(binary.length);
  const bytes = new Uint8Array(buffer);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function inferMimeType(file: File, kind: 'video' | 'pdf' | 'book'): string {
  if (file.type && file.type.trim()) {
    return file.type.trim().slice(0, 120);
  }
  const lower = file.name.toLowerCase();
  if (lower.endsWith('.pdf') || kind === 'pdf') return 'application/pdf';
  if (lower.endsWith('.mp4')) return 'video/mp4';
  if (lower.endsWith('.webm')) return 'video/webm';
  if (lower.endsWith('.mov')) return 'video/quicktime';
  if (lower.endsWith('.m4v')) return 'video/x-m4v';
  if (lower.endsWith('.ogg')) return 'video/ogg';
  if (lower.endsWith('.epub')) return 'application/epub+zip';
  if (lower.endsWith('.docx')) {
    return 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
  }
  if (lower.endsWith('.doc')) return 'application/msword';
  return kind === 'video' ? 'video/mp4' : 'application/octet-stream';
}

function uploadViaFirebaseStorage(
  file: File,
  kind: 'video' | 'pdf' | 'book',
  onProgress: (pct: number) => void
): Promise<string> {
  return new Promise((resolve, reject) => {
    const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, '_');
    const folder = kind === 'video' ? 'videos' : 'materials';
    const storageRef = ref(storage, `${folder}/${Date.now()}_${safeName}`);
    const uploadTask = uploadBytesResumable(storageRef, file);

    let lastPct = 0;
    let stallTimer: ReturnType<typeof setTimeout> | null = setTimeout(() => {
      if (lastPct < 2) {
        try {
          uploadTask.cancel();
        } catch {
          // Ignore cancel errors
        }
        reject(new Error('FIREBASE_STORAGE_STALLED'));
      }
    }, 6000);

    const clearStall = () => {
      if (stallTimer) {
        clearTimeout(stallTimer);
        stallTimer = null;
      }
    };

    uploadTask.on(
      'state_changed',
      (snapshot) => {
        const pct =
          snapshot.totalBytes > 0
            ? Math.round((snapshot.bytesTransferred / snapshot.totalBytes) * 100)
            : 0;
        lastPct = pct;
        onProgress(pct);
        if (pct >= 2) clearStall();
      },
      (err) => {
        clearStall();
        reject(new Error(err?.message || 'FIREBASE_STORAGE_FAILED'));
      },
      async () => {
        clearStall();
        try {
          const downloadURL = await getDownloadURL(uploadTask.snapshot.ref);
          onProgress(100);
          resolve(downloadURL);
        } catch (err: any) {
          reject(new Error(err?.message || 'Failed to retrieve uploaded file URL.'));
        }
      }
    );
  });
}

async function uploadToFirestoreFileStore(
  file: File,
  kind: 'video' | 'pdf' | 'book',
  onProgress: (pct: number) => void
): Promise<string> {
  const uid = auth.currentUser?.uid;
  if (!uid) {
    throw new Error('You must be signed in to upload files.');
  }
  if (file.size <= 0) {
    throw new Error('Selected file is empty.');
  }
  if (file.size > MAX_FIRESTORE_FILE_BYTES) {
    throw new Error(
      'Firebase Storage is not enabled on this project, so local uploads are capped at 12 MB. Use a smaller file (<= 12 MB) or paste a direct HTTPS / Google Drive link.'
    );
  }

  onProgress(3);
  const buffer = await file.arrayBuffer();
  const allBytes = new Uint8Array(buffer);
  const chunkCount = Math.ceil(allBytes.length / CHUNK_BINARY_BYTES);
  const fileId = `file_${Math.random().toString(36).substring(2, 9)}_${Date.now().toString(36)}`;
  const fileName = (file.name || 'resource').trim().slice(0, 200) || 'resource';
  const mimeType = inferMimeType(file, kind);

  const metaPath = `storedFiles/${fileId}`;
  try {
    await setDoc(doc(db, 'storedFiles', fileId), {
      id: fileId,
      fileName,
      mimeType,
      sizeBytes: allBytes.length,
      chunkCount,
      uploadedBy: uid,
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, metaPath);
  }

  onProgress(8);

  for (let i = 0; i < chunkCount; i++) {
    const start = i * CHUNK_BINARY_BYTES;
    const end = Math.min(start + CHUNK_BINARY_BYTES, allBytes.length);
    const slice = allBytes.subarray(start, end);
    const encoded = arrayBufferToBase64(slice);
    const chunkId = `chunk_${i}`;
    const chunkPath = `storedFiles/${fileId}/chunks/${chunkId}`;

    try {
      await setDoc(doc(collection(db, 'storedFiles', fileId, 'chunks'), chunkId), {
        id: chunkId,
        index: i,
        data: encoded,
        uploadedBy: uid,
        createdAt: serverTimestamp(),
      });
    } catch (error) {
      // Best-effort cleanup of parent metadata so partial files don't linger
      try {
        await deleteDoc(doc(db, 'storedFiles', fileId));
      } catch {
        // Ignore cleanup errors
      }
      handleFirestoreError(error, OperationType.CREATE, chunkPath);
    }

    const pct = 10 + Math.round(((i + 1) / chunkCount) * 88);
    onProgress(Math.min(98, pct));
  }

  onProgress(100);
  return `${STORED_FILE_URL_PREFIX}${fileId}`;
}

export async function uploadStudyFile(
  file: File,
  kind: 'video' | 'pdf' | 'book',
  onProgress: (pct: number) => void
): Promise<{ url: string; backend: 'firebase-storage' | 'firestore' }> {
  if (!auth.currentUser?.uid) {
    throw new Error('You must be signed in to upload files.');
  }

  const storageAvailable = await isFirebaseStorageAvailable();
  if (storageAvailable) {
    if (file.size > MAX_FIREBASE_STORAGE_BYTES) {
      throw new Error('File size exceeds the 50 MB limit.');
    }
    try {
      const url = await uploadViaFirebaseStorage(file, kind, onProgress);
      return { url, backend: 'firebase-storage' };
    } catch (err: any) {
      if (file.size <= MAX_FIRESTORE_FILE_BYTES) {
        onProgress(0);
        const url = await uploadToFirestoreFileStore(file, kind, onProgress);
        return { url, backend: 'firestore' };
      }
      throw new Error(
        err?.message === 'FIREBASE_STORAGE_STALLED'
          ? 'Firebase Storage upload timed out for a large file (> 12 MB). Try a smaller file or paste a direct HTTPS link.'
          : err?.message || 'File upload failed.'
      );
    }
  }

  const url = await uploadToFirestoreFileStore(file, kind, onProgress);
  return { url, backend: 'firestore' };
}

export interface LoadedStoredFile {
  blobUrl: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
}

export async function fetchStoredFileBlob(
  fileId: string,
  onProgress?: (pct: number) => void
): Promise<LoadedStoredFile> {
  const metaPath = `storedFiles/${fileId}`;
  let metaData: any;
  try {
    const metaSnap = await getDoc(doc(db, 'storedFiles', fileId));
    if (!metaSnap.exists()) {
      throw new Error('Uploaded file record was not found.');
    }
    metaData = metaSnap.data();
  } catch (error: any) {
    if (error?.message === 'Uploaded file record was not found.') throw error;
    handleFirestoreError(error, OperationType.GET, metaPath);
  }

  const chunkCount = Number(metaData.chunkCount || 0);
  if (chunkCount <= 0) {
    throw new Error('Stored file contains no chunks.');
  }

  const parts: Uint8Array<ArrayBuffer>[] = new Array(chunkCount);
  const batchSize = 4;
  for (let start = 0; start < chunkCount; start += batchSize) {
    const end = Math.min(start + batchSize, chunkCount);
    const batchPromises = [];
    for (let i = start; i < end; i++) {
      const chunkId = `chunk_${i}`;
      const chunkPath = `storedFiles/${fileId}/chunks/${chunkId}`;
      batchPromises.push(
        getDoc(doc(db, 'storedFiles', fileId, 'chunks', chunkId))
          .then((snap) => {
            if (!snap.exists()) {
              throw new Error(`Missing file chunk ${i + 1} of ${chunkCount}.`);
            }
            const raw = snap.data()?.data;
            if (typeof raw !== 'string') {
              throw new Error(`Invalid file chunk ${i + 1}.`);
            }
            parts[i] = base64ToUint8Array(raw);
          })
          .catch((error: any) => {
            if (
              typeof error?.message === 'string' &&
              (error.message.startsWith('Missing file chunk') ||
                error.message.startsWith('Invalid file chunk'))
            ) {
              throw error;
            }
            handleFirestoreError(error, OperationType.GET, chunkPath);
          })
      );
    }
    await Promise.all(batchPromises);
    onProgress?.(Math.round((end / chunkCount) * 100));
  }

  const mimeType = String(metaData.mimeType || 'application/octet-stream');
  const fileName = String(metaData.fileName || 'study-material');
  const sizeBytes = Number(metaData.sizeBytes || 0);
  const blob = new Blob(parts, { type: mimeType });
  const blobUrl = URL.createObjectURL(blob);

  return { blobUrl, fileName, mimeType, sizeBytes };
}

export async function deleteStoredFileByUrl(url: string): Promise<void> {
  const fileId = extractStoredFileId(url);
  if (!fileId) return;

  try {
    const metaSnap = await getDoc(doc(db, 'storedFiles', fileId));
    if (metaSnap.exists()) {
      const chunkCount = Number(metaSnap.data()?.chunkCount || 0);
      const chunkDeletes: Promise<void>[] = [];
      for (let i = 0; i < chunkCount; i++) {
        chunkDeletes.push(
          deleteDoc(doc(db, 'storedFiles', fileId, 'chunks', `chunk_${i}`)).catch(
            () => undefined
          )
        );
      }
      await Promise.all(chunkDeletes);
    }
    await deleteDoc(doc(db, 'storedFiles', fileId));
  } catch {
    // Non-fatal cleanup
  }
}
