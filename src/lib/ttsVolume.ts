import { useEffect, useState } from 'react';

const TTS_VOLUME_STORAGE_KEY = 'learnova_tts_volume';
const TTS_VOLUME_EVENT = 'learnova-tts-volume-change';
const DEFAULT_TTS_VOLUME = 0.85;

export function clampTtsVolume(value: number): number {
  if (!Number.isFinite(value)) return DEFAULT_TTS_VOLUME;
  return Math.min(1, Math.max(0, Math.round(value * 100) / 100));
}

export function getGlobalTtsVolume(): number {
  if (typeof window === 'undefined') return DEFAULT_TTS_VOLUME;
  try {
    const raw = window.localStorage.getItem(TTS_VOLUME_STORAGE_KEY);
    if (raw === null) return DEFAULT_TTS_VOLUME;
    const parsed = Number(raw);
    return Number.isFinite(parsed) ? clampTtsVolume(parsed) : DEFAULT_TTS_VOLUME;
  } catch {
    return DEFAULT_TTS_VOLUME;
  }
}

export function setGlobalTtsVolume(value: number): number {
  const clamped = clampTtsVolume(value);
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(TTS_VOLUME_STORAGE_KEY, String(clamped));
    } catch {
      // Ignore storage restrictions
    }
    window.dispatchEvent(new CustomEvent<number>(TTS_VOLUME_EVENT, { detail: clamped }));
  }
  return clamped;
}

export function subscribeGlobalTtsVolume(listener: (volume: number) => void): () => void {
  if (typeof window === 'undefined') return () => {};

  const handleCustom = (event: Event) => {
    const detail = (event as CustomEvent<number>).detail;
    listener(typeof detail === 'number' ? clampTtsVolume(detail) : getGlobalTtsVolume());
  };

  const handleStorage = (event: StorageEvent) => {
    if (event.key === TTS_VOLUME_STORAGE_KEY) {
      listener(getGlobalTtsVolume());
    }
  };

  window.addEventListener(TTS_VOLUME_EVENT, handleCustom);
  window.addEventListener('storage', handleStorage);
  return () => {
    window.removeEventListener(TTS_VOLUME_EVENT, handleCustom);
    window.removeEventListener('storage', handleStorage);
  };
}

export function useGlobalTtsVolume(): [number, (value: number) => void] {
  const [volume, setVolumeState] = useState<number>(() => getGlobalTtsVolume());

  useEffect(() => {
    setVolumeState(getGlobalTtsVolume());
    return subscribeGlobalTtsVolume(setVolumeState);
  }, []);

  const updateVolume = (next: number) => {
    const clamped = setGlobalTtsVolume(next);
    setVolumeState(clamped);
  };

  return [volume, updateVolume];
}
