import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  CheckCircle2,
  Clock,
  Copy,
  Crown,
  FileSpreadsheet,
  FileQuestion,
  Loader2,
  LogIn,
  Mic,
  Play,
  Plus,
  RotateCcw,
  Send,
  Square,
  Swords,
  Trash2,
  Trophy,
  Users,
  Volume2,
  VolumeX,
  XCircle,
} from 'lucide-react';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import { useAuth } from '../hooks/useAuth';
import { LANGUAGE_OPTIONS, type AppLanguage, useLanguage } from '../hooks/useLanguage';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import {
  aiService,
  type MockExamGradeResult,
  type MockExamPaper,
  type QuizBattleQuestion,
  type VivaAnswerResult,
} from '../services/ai';
import { showToast } from '../lib/toastBus';
import { getGlobalTtsVolume, subscribeGlobalTtsVolume } from '../lib/ttsVolume';

type CompeteMode = 'mcq' | 'exam' | 'interview';

interface InterviewPack {
  topicSummary: string;
  keyConcepts: string[];
  interviewQuestions: string[];
}

interface CompeteRoomDoc {
  id: string;
  roomCode: string;
  mode: CompeteMode;
  subject: string;
  topic: string;
  language: AppLanguage;
  status: 'waiting' | 'active' | 'finished';
  hostId: string;
  hostName: string;
  questions: QuizBattleQuestion[];
  examPaper?: MockExamPaper;
  interviewPack?: InterviewPack;
  questionDurationSeconds: number;
  startedAtMs: number;
  createdAt?: unknown;
  updatedAt?: unknown;
}

interface ParticipantDoc {
  uid: string;
  displayName: string;
  roomCode: string;
  mode: CompeteMode;
  score: number;
  maxScore: number;
  answeredCount: number;
  totalItems: number;
  mcqAnswers: number[];
  summaryNote: string;
  completed: boolean;
  finishedAtMs: number;
  joinedAt?: unknown;
  updatedAt?: unknown;
}

const MODE_META: Record<
  CompeteMode,
  {
    label: string;
    shortLabel: string;
    description: string;
    defaultDurationSec: number;
    Icon: React.ComponentType<{ size?: number; className?: string }>;
  }
> = {
  mcq: {
    label: 'MCQs Sprint',
    shortLabel: 'MCQs',
    description: '10 timed multiple-choice questions with live multi-student leaderboard & review.',
    defaultDurationSec: 20,
    Icon: FileQuestion,
  },
  exam: {
    label: 'Board Exam Challenge',
    shortLabel: 'Via Exam',
    description: 'Shared Section A + B + C exam paper graded by AI examiner for everyone in the room.',
    defaultDurationSec: 1500,
    Icon: FileSpreadsheet,
  },
  interview: {
    label: 'Oral Interview (Viva)',
    shortLabel: 'Via Interview',
    description: 'Live speaking examiner asks shared viva questions; answer by mic or text to rank live.',
    defaultDurationSec: 90,
    Icon: Mic,
  },
};

const SUBJECT_LIST = [
  'Physics',
  'Mathematics',
  'Chemistry',
  'Biology',
  'Computer Science',
  'Electrical Engineering',
  'General STEM',
];

const QUICK_TOPICS: Record<string, string[]> = {
  Physics: ['Newton Laws & Motion', 'Electricity & Circuits', 'Waves & Optics'],
  Mathematics: ['Quadratic Equations', 'Trigonometry', 'Derivatives & Limits'],
  Chemistry: ['Acids, Bases & pH', 'Chemical Bonding', 'Stoichiometry & Moles'],
  Biology: ['Cell Biology & Organelles', 'Genetics & DNA', 'Human Physiology'],
  'Computer Science': ['Algorithms & Loops', 'Data Structures', 'Boolean Logic & Binary'],
  'Electrical Engineering': ['Ohm’s & Kirchhoff Laws', 'Logic Gates', 'AC & RC Circuits'],
  'General STEM': ['Mixed Science & Math Sprint', 'Board Exam Core Concepts'],
};

function formatDurationMs(ms: number): string {
  if (!ms || ms <= 0) return '—';
  const totalSec = Math.round(ms / 1000);
  const m = Math.floor(totalSec / 60);
  const s = totalSec % 60;
  return m > 0 ? `${m}m ${s}s` : `${s}s`;
}

function formatClockSeconds(totalSec: number): string {
  const safe = Math.max(0, Math.floor(totalSec));
  const m = Math.floor(safe / 60);
  const s = safe % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

function getParticipantBounds(roomData: CompeteRoomDoc): { maxScore: number; totalItems: number } {
  if (roomData.mode === 'mcq') {
    const count = Math.max(1, roomData.questions?.length || 10);
    return { maxScore: count, totalItems: count };
  }
  if (roomData.mode === 'exam') {
    const maxScore = Math.max(1, Math.min(500, Math.round(roomData.examPaper?.totalMarks || 25)));
    return { maxScore, totalItems: 1 };
  }
  const qCount = Math.max(1, Math.min(20, roomData.interviewPack?.interviewQuestions?.length || 3));
  return { maxScore: qCount * 10, totalItems: qCount };
}

function downsampleBuffer(buffer: Float32Array, sampleRate: number, targetRate: number): Float32Array {
  if (targetRate >= sampleRate) return buffer;
  const ratio = sampleRate / targetRate;
  const newLength = Math.round(buffer.length / ratio);
  const result = new Float32Array(newLength);
  let offsetResult = 0;
  let offsetBuffer = 0;
  while (offsetResult < result.length) {
    const nextOffsetBuffer = Math.round((offsetResult + 1) * ratio);
    let accum = 0;
    let count = 0;
    for (let i = offsetBuffer; i < nextOffsetBuffer && i < buffer.length; i++) {
      accum += buffer[i];
      count++;
    }
    result[offsetResult] = count > 0 ? accum / count : 0;
    offsetResult++;
    offsetBuffer = nextOffsetBuffer;
  }
  return result;
}

function encodeWavBase64(chunks: Float32Array[], inputSampleRate: number, targetSampleRate = 16000): string {
  const totalLen = chunks.reduce((acc, c) => acc + c.length, 0);
  const merged = new Float32Array(totalLen);
  let offset = 0;
  for (const c of chunks) {
    merged.set(c, offset);
    offset += c.length;
  }
  const samples = downsampleBuffer(merged, inputSampleRate, targetSampleRate);
  const dataLength = samples.length * 2;
  const buffer = new ArrayBuffer(44 + dataLength);
  const view = new DataView(buffer);
  const writeStr = (pos: number, str: string) => {
    for (let i = 0; i < str.length; i++) view.setUint8(pos + i, str.charCodeAt(i));
  };
  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + dataLength, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, targetSampleRate, true);
  view.setUint32(28, targetSampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeStr(36, 'data');
  view.setUint32(40, dataLength, true);

  let idx = 44;
  for (let i = 0; i < samples.length; i++) {
    const s = Math.max(-1, Math.min(1, samples[i]));
    view.setInt16(idx, s < 0 ? s * 0x8000 : s * 0x7fff, true);
    idx += 2;
  }

  const bytes = new Uint8Array(buffer);
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

function readSavedRoomCodes(uid?: string): string[] {
  if (!uid) return [];
  try {
    const raw = localStorage.getItem(`learnova_compete_rooms_${uid}`);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed.filter((c) => typeof c === 'string' && /^\d{4}$/.test(c)) : [];
  } catch {
    return [];
  }
}

function saveRoomCodeLocally(uid: string | undefined, code: string) {
  if (!uid || !/^\d{4}$/.test(code)) return;
  try {
    const existing = readSavedRoomCodes(uid).filter((c) => c !== code);
    localStorage.setItem(`learnova_compete_rooms_${uid}`, JSON.stringify([code, ...existing].slice(0, 10)));
  } catch {
    // Ignore storage quota errors
  }
}

export default function QuizBattleRoom() {
  const { user, profile } = useAuth();
  const { language } = useLanguage();

  const [lobbyTab, setLobbyTab] = useState<'create' | 'join'>('create');
  const [mode, setMode] = useState<CompeteMode>('mcq');
  const [subject, setSubject] = useState('Physics');
  const [topic, setTopic] = useState('Newton Laws & Motion');
  const [notesText, setNotesText] = useState('');
  const [battleLang, setBattleLang] = useState<AppLanguage>(language);
  const [questionTimerSec, setQuestionTimerSec] = useState(20);

  const [joinCodeInput, setJoinCodeInput] = useState('');
  const [creatingRoom, setCreatingRoom] = useState(false);
  const [joiningRoom, setJoiningRoom] = useState(false);
  const [startingMatch, setStartingMatch] = useState(false);
  const [submittingAnswer, setSubmittingAnswer] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [activeRoomCode, setActiveRoomCode] = useState<string | null>(null);
  const [room, setRoom] = useState<CompeteRoomDoc | null>(null);
  const [participants, setParticipants] = useState<ParticipantDoc[]>([]);
  const [recentRooms, setRecentRooms] = useState<CompeteRoomDoc[]>([]);
  const [loadingRecent, setLoadingRecent] = useState(false);

  // MCQ Mode state
  const [selectedChoice, setSelectedChoice] = useState<number | null>(null);
  const [timeLeft, setTimeLeft] = useState<number>(20);
  const autoAdvanceLockRef = useRef<string>('');

  // Exam Mode state
  const [examSecAAnswers, setExamSecAAnswers] = useState<Record<string, number>>({});
  const [examSecBAnswers, setExamSecBAnswers] = useState<Record<string, string>>({});
  const [examSecCAnswer, setExamSecCAnswer] = useState('');
  const [examSecondsRemaining, setExamSecondsRemaining] = useState<number>(1500);
  const [examGrading, setExamGrading] = useState(false);
  const [myExamResult, setMyExamResult] = useState<MockExamGradeResult | null>(null);

  // Interview Mode state
  const [interviewTextAnswer, setInterviewTextAnswer] = useState('');
  const [interviewResults, setInterviewResults] = useState<VivaAnswerResult[]>([]);
  const [interviewEvaluating, setInterviewEvaluating] = useState(false);
  const [isRecordingVoice, setIsRecordingVoice] = useState(false);
  const [isSpeakingPrompt, setIsSpeakingPrompt] = useState(false);
  const [voiceMuted, setVoiceMuted] = useState(false);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const processorRef = useRef<ScriptProcessorNode | null>(null);
  const wavChunksRef = useRef<Float32Array[]>([]);
  const sampleRateRef = useRef<number>(44100);
  const spokenInterviewIdxRef = useRef<string>('');

  useEffect(() => {
    return subscribeGlobalTtsVolume((vol) => {
      if (audioRef.current) {
        audioRef.current.volume = vol;
      }
    });
  }, []);

  const playerName = useMemo(() => {
    const raw = profile?.displayName || user?.displayName || user?.email?.split('@')[0] || 'Student';
    return raw.trim().slice(0, 60) || 'Student';
  }, [profile?.displayName, user?.displayName, user?.email]);

  const stopSpeech = useCallback(() => {
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current = null;
    }
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
    setIsSpeakingPrompt(false);
  }, []);

  const speakPrompt = useCallback(
    async (text: string, lang: AppLanguage) => {
      if (voiceMuted || !text.trim()) return;
      stopSpeech();
      try {
        const tts = await aiService.synthesizeVoice({
          text: text.slice(0, 900),
          voiceName: 'Charon',
          style:
            lang === 'sd'
              ? 'Clear, steady Sindhi oral board examiner.'
              : lang === 'ur'
                ? 'Clear, respectful Urdu oral board examiner.'
                : 'Clear, encouraging STEM interview examiner.',
        });
        if (tts.audioBase64) {
          const audio = new Audio(`data:${tts.mimeType || 'audio/wav'};base64,${tts.audioBase64}`);
          audio.volume = getGlobalTtsVolume();
          audioRef.current = audio;
          audio.onended = () => setIsSpeakingPrompt(false);
          audio.onerror = () => setIsSpeakingPrompt(false);
          setIsSpeakingPrompt(true);
          await audio.play();
          return;
        }
        throw new Error('No TTS audio returned');
      } catch {
        if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
          window.speechSynthesis.cancel();
          const utter = new SpeechSynthesisUtterance(text);
          utter.lang = lang === 'sd' ? 'sd-PK' : lang === 'ur' ? 'ur-PK' : 'en-US';
          const voices = window.speechSynthesis.getVoices();
          const prefix = lang === 'ur' ? 'ur' : lang === 'sd' ? 'sd' : 'en';
          const matched = voices.find((v) => v.lang.toLowerCase().startsWith(prefix));
          if (matched) utter.voice = matched;
          utter.volume = getGlobalTtsVolume();
          utter.onend = () => setIsSpeakingPrompt(false);
          utter.onerror = () => setIsSpeakingPrompt(false);
          setIsSpeakingPrompt(true);
          window.speechSynthesis.speak(utter);
        }
      }
    },
    [stopSpeech, voiceMuted]
  );

  const loadRecentRooms = useCallback(async () => {
    if (!user) return;
    setLoadingRecent(true);
    try {
      const hostedQ = query(collection(db, 'quizBattles'), where('hostId', '==', user.uid));
      const hostedSnap = await getDocs(hostedQ);
      const merged = new Map<string, CompeteRoomDoc>();
      hostedSnap.forEach((d) => merged.set(d.id, d.data() as CompeteRoomDoc));

      const localCodes = readSavedRoomCodes(user.uid).filter((c) => !merged.has(c)).slice(0, 5);
      await Promise.all(
        localCodes.map(async (c) => {
          try {
            const snap = await getDoc(doc(db, 'quizBattles', c));
            if (snap.exists()) merged.set(snap.id, snap.data() as CompeteRoomDoc);
          } catch {
            // Room may have been deleted
          }
        })
      );

      setRecentRooms(Array.from(merged.values()).slice(0, 8));
    } catch (err) {
      try {
        handleFirestoreError(err, OperationType.LIST, 'quizBattles');
      } catch {
        // Handled cleanly in UI
      }
    } finally {
      setLoadingRecent(false);
    }
  }, [user]);

  useEffect(() => {
    void loadRecentRooms();
  }, [loadRecentRooms]);

  useEffect(() => {
    return () => {
      stopSpeech();
      if (processorRef.current) processorRef.current.disconnect();
      if (mediaStreamRef.current) mediaStreamRef.current.getTracks().forEach((t) => t.stop());
      if (audioCtxRef.current && audioCtxRef.current.state !== 'closed') {
        void audioCtxRef.current.close();
      }
    };
  }, [stopSpeech]);

  const ensureParticipantRecord = useCallback(
    async (roomData: CompeteRoomDoc) => {
      if (!user) return;
      const participantRef = doc(db, 'quizBattles', roomData.roomCode, 'participants', user.uid);
      const snap = await getDoc(participantRef);
      if (snap.exists()) return;
      const bounds = getParticipantBounds(roomData);
      await setDoc(participantRef, {
        uid: user.uid,
        displayName: playerName,
        roomCode: roomData.roomCode,
        mode: roomData.mode || 'mcq',
        score: 0,
        maxScore: bounds.maxScore,
        answeredCount: 0,
        totalItems: bounds.totalItems,
        mcqAnswers: [],
        summaryNote: '',
        completed: false,
        finishedAtMs: 0,
        joinedAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    },
    [playerName, user]
  );

  // Real-time listener for room + all multi-student participants
  useEffect(() => {
    if (!activeRoomCode || !user) return;
    const roomRef = doc(db, 'quizBattles', activeRoomCode);
    const partsRef = collection(db, 'quizBattles', activeRoomCode, 'participants');

    const unsubRoom = onSnapshot(
      roomRef,
      (snap) => {
        if (!snap.exists()) {
          setRoom(null);
          setParticipants([]);
          setActiveRoomCode(null);
          setErrorMsg(`Room ${activeRoomCode} was closed by the host.`);
          return;
        }
        const raw = snap.data() as Partial<CompeteRoomDoc>;
        const normalized: CompeteRoomDoc = {
          ...(raw as CompeteRoomDoc),
          mode: (raw.mode as CompeteMode) || 'mcq',
          questions: Array.isArray(raw.questions) ? raw.questions : [],
        };
        setRoom(normalized);
        saveRoomCodeLocally(user.uid, normalized.roomCode);
      },
      (err) => {
        try {
          handleFirestoreError(err, OperationType.GET, `quizBattles/${activeRoomCode}`);
        } catch (e: unknown) {
          setErrorMsg(e instanceof Error ? e.message : 'Unable to sync competition room.');
        }
      }
    );

    const unsubParts = onSnapshot(
      partsRef,
      (snap) => {
        const list = snap.docs.map((d) => d.data() as ParticipantDoc);
        list.sort((a, b) => {
          if (b.score !== a.score) return b.score - a.score;
          if (b.answeredCount !== a.answeredCount) return b.answeredCount - a.answeredCount;
          if (a.finishedAtMs > 0 && b.finishedAtMs > 0) return a.finishedAtMs - b.finishedAtMs;
          return a.displayName.localeCompare(b.displayName);
        });
        setParticipants(list);
      },
      (err) => {
        console.warn('Participants listener notice:', err);
      }
    );

    return () => {
      unsubRoom();
      unsubParts();
    };
  }, [activeRoomCode, user]);

  const isHost = Boolean(user && room && room.hostId === user.uid);
  const myParticipant = useMemo(
    () => participants.find((p) => p.uid === user?.uid) || null,
    [participants, user?.uid]
  );

  const sortedStandings = useMemo(() => {
    return [...participants].sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score;
      if (a.finishedAtMs > 0 && b.finishedAtMs > 0) return a.finishedAtMs - b.finishedAtMs;
      if (a.completed !== b.completed) return a.completed ? -1 : 1;
      return b.answeredCount - a.answeredCount;
    });
  }, [participants]);

  const handleModeChange = (nextMode: CompeteMode) => {
    setMode(nextMode);
    setQuestionTimerSec(MODE_META[nextMode].defaultDurationSec);
  };

  const resetLocalSessionState = () => {
    setSelectedChoice(null);
    setExamSecAAnswers({});
    setExamSecBAnswers({});
    setExamSecCAnswer('');
    setMyExamResult(null);
    setInterviewTextAnswer('');
    setInterviewResults([]);
    spokenInterviewIdxRef.current = '';
    stopSpeech();
  };

  const handleCreateRoom = async () => {
    if (!user) {
      setErrorMsg('Please sign in first to host a competition.');
      return;
    }
    if (!topic.trim()) {
      setErrorMsg('Enter a topic before generating the competition room.');
      return;
    }
    setCreatingRoom(true);
    setErrorMsg(null);
    resetLocalSessionState();

    try {
      let generatedQuestions: QuizBattleQuestion[] = [];
      let examPaper: MockExamPaper | undefined;
      let interviewPack: InterviewPack | undefined;

      if (mode === 'mcq') {
        generatedQuestions = await aiService.generateQuizBattleQuestions({
          subject,
          topic: topic.trim(),
          notesText: notesText.trim() || undefined,
          count: 10,
          language: battleLang,
        });
        if (!generatedQuestions.length) {
          throw new Error('Could not generate MCQs for this topic.');
        }
      } else if (mode === 'exam') {
        examPaper = await aiService.generateMockExam({
          subject,
          boardStandard: 'Sindh / Federal Board Pattern',
          chapterOrTopic: topic.trim(),
          notesText: notesText.trim() || undefined,
          language: battleLang,
        });
      } else {
        interviewPack = await aiService.generateCompeteInterviewQuestions({
          subject,
          topic: topic.trim(),
          notesText: notesText.trim() || undefined,
          count: 3,
          language: battleLang,
        });
      }

      let roomCode = '';
      for (let attempt = 0; attempt < 8; attempt++) {
        const candidate = String(Math.floor(1000 + Math.random() * 9000));
        const existing = await getDoc(doc(db, 'quizBattles', candidate));
        if (!existing.exists()) {
          roomCode = candidate;
          break;
        }
      }
      if (!roomCode) {
        roomCode = String(Math.floor(1000 + Math.random() * 9000));
      }

      const clampedDuration =
        mode === 'mcq'
          ? Math.min(60, Math.max(10, questionTimerSec))
          : mode === 'exam'
            ? 1500
            : Math.min(180, Math.max(30, questionTimerSec));

      const roomPayload: CompeteRoomDoc = {
        id: roomCode,
        roomCode,
        mode,
        subject,
        topic: topic.trim().slice(0, 180),
        language: battleLang,
        status: 'waiting',
        hostId: user.uid,
        hostName: playerName,
        questions: generatedQuestions.slice(0, 10),
        ...(examPaper ? { examPaper } : {}),
        ...(interviewPack ? { interviewPack } : {}),
        questionDurationSeconds: clampedDuration,
        startedAtMs: 0,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };

      await setDoc(doc(db, 'quizBattles', roomCode), roomPayload);
      await ensureParticipantRecord(roomPayload);
      saveRoomCodeLocally(user.uid, roomCode);

      setActiveRoomCode(roomCode);
      void loadRecentRooms();
      showToast({
        variant: 'success',
        title: `Compete Room ${roomCode} Ready`,
        message: `Share code ${roomCode} with classmates to join ${MODE_META[mode].shortLabel}.`,
      });
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to create competition room.');
    } finally {
      setCreatingRoom(false);
    }
  };

  const handleJoinRoom = async (codeOverride?: string) => {
    if (!user) return;
    const code = (codeOverride ?? joinCodeInput).trim();
    if (!/^\d{4}$/.test(code)) {
      setErrorMsg('Enter a valid 4-digit room code (e.g. 4821).');
      return;
    }

    setJoiningRoom(true);
    setErrorMsg(null);
    resetLocalSessionState();
    try {
      const roomRef = doc(db, 'quizBattles', code);
      const snap = await getDoc(roomRef);
      if (!snap.exists()) {
        setErrorMsg(`No active room found with code ${code}.`);
        return;
      }
      const data = snap.data() as CompeteRoomDoc;
      if (data.status !== 'finished') {
        await ensureParticipantRecord({
          ...data,
          mode: data.mode || 'mcq',
          questions: Array.isArray(data.questions) ? data.questions : [],
        });
      }
      saveRoomCodeLocally(user.uid, code);
      setActiveRoomCode(code);
      void loadRecentRooms();
      showToast({
        variant: 'success',
        title: `Joined Room ${code}`,
        message: `${MODE_META[data.mode || 'mcq'].label} hosted by ${data.hostName}.`,
      });
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to join room.');
    } finally {
      setJoiningRoom(false);
    }
  };

  const handleStartCompetition = async () => {
    if (!room || !user || !isHost) return;
    if (participants.length < 1) return;
    setStartingMatch(true);
    setErrorMsg(null);
    try {
      await ensureParticipantRecord(room);
      await updateDoc(doc(db, 'quizBattles', room.roomCode), {
        status: 'active',
        startedAtMs: Date.now(),
        updatedAt: serverTimestamp(),
      });
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to start competition.');
    } finally {
      setStartingMatch(false);
    }
  };

  const handleDeleteRoom = async (code: string) => {
    try {
      await deleteDoc(doc(db, 'quizBattles', code));
      if (activeRoomCode === code) {
        setActiveRoomCode(null);
        setRoom(null);
        setParticipants([]);
      }
      void loadRecentRooms();
    } catch (err: unknown) {
      showToast({
        variant: 'error',
        title: 'Delete Failed',
        message: err instanceof Error ? err.message : 'Could not delete room.',
      });
    }
  };

  const handleFinalizeCompetition = async () => {
    if (!room || !user) return;
    if (!isHost) {
      showToast({
        variant: 'info',
        title: 'Waiting for Host',
        message: `${room.hostName} can finalize the competition when all students finish.`,
      });
      return;
    }
    try {
      await updateDoc(doc(db, 'quizBattles', room.roomCode), {
        status: 'finished',
        updatedAt: serverTimestamp(),
      });
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not finalize competition.');
    }
  };

  // ==================== MODE 1: MCQ COMMIT & TIMER ====================
  const mcqIndex = room?.mode === 'mcq' ? (myParticipant?.answeredCount ?? 0) : 0;
  const totalMcqs = room?.questions?.length || 10;
  const activeMcq = room?.mode === 'mcq' && room.status === 'active' ? room.questions[mcqIndex] : undefined;

  const commitMcqAnswer = useCallback(
    async (choiceIndex: number) => {
      if (!room || !user || !myParticipant || submittingAnswer || myParticipant.completed) return;
      if (room.mode !== 'mcq') return;

      const idx = myParticipant.answeredCount;
      if (idx >= room.questions.length) return;
      const question = room.questions[idx];
      if (!question) return;

      setSubmittingAnswer(true);
      setSelectedChoice(choiceIndex >= 0 ? choiceIndex : null);
      try {
        const isCorrect = choiceIndex === question.correctIndex;
        const nextAnswers = [...(myParticipant.mcqAnswers || []), choiceIndex];
        const nextAnswered = idx + 1;
        const nextScore = myParticipant.score + (isCorrect ? 1 : 0);
        const completed = nextAnswered >= room.questions.length;
        const elapsedMs = completed && room.startedAtMs ? Math.min(7200000, Math.max(1000, Date.now() - room.startedAtMs)) : 0;

        await updateDoc(doc(db, 'quizBattles', room.roomCode, 'participants', user.uid), {
          displayName: playerName,
          score: nextScore,
          answeredCount: nextAnswered,
          mcqAnswers: nextAnswers,
          summaryNote: `${nextScore}/${room.questions.length} MCQs correct`,
          completed,
          finishedAtMs: elapsedMs,
          updatedAt: serverTimestamp(),
        });

        setSelectedChoice(null);
      } catch (err: unknown) {
        setErrorMsg(err instanceof Error ? err.message : 'Could not save MCQ answer.');
      } finally {
        setSubmittingAnswer(false);
      }
    },
    [myParticipant, playerName, room, submittingAnswer, user]
  );

  useEffect(() => {
    if (!room || room.mode !== 'mcq' || room.status !== 'active' || !myParticipant || myParticipant.completed) {
      return;
    }
    if (mcqIndex >= room.questions.length) return;
    setTimeLeft(room.questionDurationSeconds || 20);
    autoAdvanceLockRef.current = '';

    const interval = window.setInterval(() => {
      setTimeLeft((prev) => {
        if (prev <= 1) {
          window.clearInterval(interval);
          const lockKey = `${room.roomCode}-${mcqIndex}`;
          if (autoAdvanceLockRef.current !== lockKey) {
            autoAdvanceLockRef.current = lockKey;
            void commitMcqAnswer(-1);
          }
          return 0;
        }
        return prev - 1;
      });
    }, 1000);

    return () => window.clearInterval(interval);
  }, [commitMcqAnswer, mcqIndex, myParticipant, room]);

  // ==================== MODE 2: EXAM CLOCK & SUBMIT ====================
  useEffect(() => {
    if (!room || room.mode !== 'exam' || room.status !== 'active' || !room.startedAtMs) return;
    const totalSec = room.questionDurationSeconds || 1500;
    const updateClock = () => {
      const elapsedSec = Math.floor((Date.now() - room.startedAtMs) / 1000);
      setExamSecondsRemaining(Math.max(0, totalSec - elapsedSec));
    };
    updateClock();
    const timer = window.setInterval(updateClock, 1000);
    return () => window.clearInterval(timer);
  }, [room]);

  const handleSubmitExamCompete = async () => {
    if (!room || !room.examPaper || !user || !myParticipant || examGrading || myParticipant.completed) return;
    setExamGrading(true);
    setErrorMsg(null);
    try {
      const sectionAScore = room.examPaper.sectionA.reduce((acc, q) => {
        return acc + (examSecAAnswers[q.id] === q.correctIndex ? 1 : 0);
      }, 0);

      const graded = await aiService.gradeMockExam({
        subject: room.subject,
        boardStandard: 'Board Exam Competition',
        language: room.language,
        examPaper: room.examPaper,
        sectionAScore,
        sectionBAnswers: examSecBAnswers,
        sectionCAnswerText: examSecCAnswer,
      });

      setMyExamResult(graded);
      const boundedScore = Math.min(myParticipant.maxScore, Math.max(0, Math.round(Number(graded.totalEarned) || 0)));
      const elapsedMs = room.startedAtMs ? Math.min(7200000, Math.max(1000, Date.now() - room.startedAtMs)) : 1000;
      const note = `${graded.gradeLabel} (${graded.percentage}%) — ${graded.examinerSummary}`.slice(0, 1400);

      await updateDoc(doc(db, 'quizBattles', room.roomCode, 'participants', user.uid), {
        displayName: playerName,
        score: boundedScore,
        answeredCount: myParticipant.totalItems,
        mcqAnswers: [],
        summaryNote: note,
        completed: true,
        finishedAtMs: elapsedMs,
        updatedAt: serverTimestamp(),
      });

      showToast({
        variant: 'success',
        title: `Exam Submitted (${boundedScore}/${myParticipant.maxScore})`,
        message: 'Your graded score is now live on the multi-student leaderboard.',
      });
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to grade your exam submission.');
    } finally {
      setExamGrading(false);
    }
  };

  // ==================== MODE 3: INTERVIEW VOICE & EVALUATION ====================
  const interviewQuestions = room?.interviewPack?.interviewQuestions || [];
  const interviewIndex = room?.mode === 'interview' ? (myParticipant?.answeredCount ?? 0) : 0;
  const activeInterviewQ =
    room?.mode === 'interview' && room.status === 'active' && !myParticipant?.completed
      ? interviewQuestions[interviewIndex]
      : undefined;

  useEffect(() => {
    if (!room || room.mode !== 'interview' || room.status !== 'active' || !activeInterviewQ) return;
    const key = `${room.roomCode}-${interviewIndex}`;
    if (spokenInterviewIdxRef.current === key) return;
    spokenInterviewIdxRef.current = key;
    void speakPrompt(activeInterviewQ, room.language);
  }, [activeInterviewQ, interviewIndex, room, speakPrompt]);

  const submitInterviewResponse = useCallback(
    async (opts: { audioBase64?: string; textAnswer?: string }) => {
      if (!room || !room.interviewPack || !user || !myParticipant || !activeInterviewQ || interviewEvaluating) {
        return;
      }
      setInterviewEvaluating(true);
      setErrorMsg(null);
      try {
        const evalRes = await aiService.submitVivaAnswer({
          subject: room.subject,
          totalQuestions: interviewQuestions.length,
          language: room.language,
          topicSummary: room.interviewPack.topicSummary,
          keyConcepts: room.interviewPack.keyConcepts,
          question: activeInterviewQ,
          questionNumber: interviewIndex + 1,
          spokenTranscript: opts.textAnswer,
          audioBase64: opts.audioBase64,
          audioMimeType: opts.audioBase64 ? 'audio/wav' : undefined,
        });

        setInterviewResults((prev) => [...prev, evalRes]);
        setInterviewTextAnswer('');

        const earned = Math.min(10, Math.max(0, Math.round(Number(evalRes.scoreOutOf10) || 0)));
        const nextScore = Math.min(myParticipant.maxScore, myParticipant.score + earned);
        const nextAnswered = interviewIndex + 1;
        const completed = nextAnswered >= interviewQuestions.length;
        const elapsedMs =
          completed && room.startedAtMs ? Math.min(7200000, Math.max(1000, Date.now() - room.startedAtMs)) : 0;
        const updatedNote = [
          myParticipant.summaryNote,
          `Q${interviewIndex + 1}: ${earned}/10 (${evalRes.verdict})`,
        ]
          .filter(Boolean)
          .join(' · ')
          .slice(0, 1400);

        await updateDoc(doc(db, 'quizBattles', room.roomCode, 'participants', user.uid), {
          displayName: playerName,
          score: nextScore,
          answeredCount: nextAnswered,
          mcqAnswers: [],
          summaryNote: updatedNote,
          completed,
          finishedAtMs: elapsedMs,
          updatedAt: serverTimestamp(),
        });

        if (evalRes.spokenResponse && !voiceMuted) {
          void speakPrompt(evalRes.spokenResponse, room.language);
        }
      } catch (err: unknown) {
        setErrorMsg(err instanceof Error ? err.message : 'Unable to evaluate interview answer.');
      } finally {
        setInterviewEvaluating(false);
      }
    },
    [
      activeInterviewQ,
      interviewEvaluating,
      interviewIndex,
      interviewQuestions.length,
      myParticipant,
      playerName,
      room,
      speakPrompt,
      user,
      voiceMuted,
    ]
  );

  const toggleVoiceRecording = async () => {
    if (isRecordingVoice) {
      setIsRecordingVoice(false);
      if (processorRef.current) {
        processorRef.current.disconnect();
        processorRef.current = null;
      }
      if (mediaStreamRef.current) {
        mediaStreamRef.current.getTracks().forEach((t) => t.stop());
        mediaStreamRef.current = null;
      }
      const chunks = wavChunksRef.current;
      wavChunksRef.current = [];
      if (audioCtxRef.current && audioCtxRef.current.state !== 'closed') {
        void audioCtxRef.current.close();
      }
      if (!chunks.length) {
        setErrorMsg('No voice detected. Hold mic longer or type your answer below.');
        return;
      }
      const audioBase64 = encodeWavBase64(chunks, sampleRateRef.current || 44100, 16000);
      await submitInterviewResponse({ audioBase64 });
      return;
    }

    stopSpeech();
    setErrorMsg(null);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      const ctx = new AudioCtx();
      sampleRateRef.current = ctx.sampleRate || 44100;
      const source = ctx.createMediaStreamSource(stream);
      const processor = ctx.createScriptProcessor(4096, 1, 1);
      wavChunksRef.current = [];
      processor.onaudioprocess = (ev) => {
        const input = ev.inputBuffer.getChannelData(0);
        wavChunksRef.current.push(new Float32Array(input));
      };
      source.connect(processor);
      processor.connect(ctx.destination);
      audioCtxRef.current = ctx;
      mediaStreamRef.current = stream;
      processorRef.current = processor;
      setIsRecordingVoice(true);
    } catch {
      setErrorMsg('Microphone permission denied. Type your interview answer below instead.');
    }
  };

  const winnerLeader = sortedStandings[0] || null;
  const isRtl = room?.language === 'sd' || room?.language === 'ur';
  const totalExamMcqs = room?.examPaper?.sectionA?.length || 0;
  const allFinished = participants.length > 0 && participants.every((p) => p.completed);

  // ==================== LOBBY VIEW (NO ACTIVE ROOM) ====================
  if (!room || !activeRoomCode) {
    return (
      <div className="max-w-5xl mx-auto space-y-8 pb-12">
        <header className="space-y-2 border-b border-border pb-6">
          <div className="flex flex-wrap items-center gap-2 text-xs font-semibold text-muted-foreground">
            <span>4-Digit Multi-Student Room</span>
            <span aria-hidden="true">·</span>
            <span>MCQs · Board Exam · Oral Interview</span>
            <span aria-hidden="true">·</span>
            <span>Real-Time Classmate Ranking</span>
          </div>
          <h1 className="text-3xl md:text-4xl font-bold tracking-tight text-foreground">
            Multi-Student Compete Arena
          </h1>
          <p className="text-sm text-muted-foreground max-w-2xl">
            Host a 4-digit room and compete with 2 or more classmates simultaneously via rapid MCQs, full AI-graded Board Exam, or live spoken Oral Interview.
          </p>
        </header>

        <div className="flex items-center gap-1.5 p-1 bg-muted rounded-xl border border-border w-fit">
          <button
            type="button"
            onClick={() => {
              setLobbyTab('create');
              setErrorMsg(null);
            }}
            className={`px-4 py-2 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer ${
              lobbyTab === 'create' ? 'bg-card text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground'
            }`}
          >
            <Plus size={14} />
            <span>Create Compete Room</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setLobbyTab('join');
              setErrorMsg(null);
            }}
            className={`px-4 py-2 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer ${
              lobbyTab === 'join' ? 'bg-card text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground'
            }`}
          >
            <LogIn size={14} />
            <span>Join With 4-Digit Code</span>
          </button>
        </div>

        {lobbyTab === 'create' ? (
          <section className="bg-card border border-border rounded-2xl p-6 md:p-8 space-y-6">
            {/* Competition Format Selector */}
            <div className="space-y-2">
              <label className="text-xs font-semibold text-muted-foreground block">
                1. Choose Competition Mode
              </label>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                {(['mcq', 'exam', 'interview'] as CompeteMode[]).map((mKey) => {
                  const cfg = MODE_META[mKey];
                  const Icon = cfg.Icon;
                  const active = mode === mKey;
                  return (
                    <button
                      key={mKey}
                      type="button"
                      onClick={() => handleModeChange(mKey)}
                      className={`text-left p-4 rounded-xl border transition-all space-y-1.5 cursor-pointer ${
                        active
                          ? 'border-primary bg-primary/10 shadow-sm'
                          : 'border-border bg-background hover:bg-muted/50'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="inline-flex items-center gap-2 text-sm font-bold text-foreground">
                          <Icon size={16} className={active ? 'text-primary' : 'text-muted-foreground'} />
                          <span>{cfg.label}</span>
                        </span>
                        {active && <CheckCircle2 size={15} className="text-primary shrink-0" />}
                      </div>
                      <p className="text-xs text-muted-foreground leading-relaxed">{cfg.description}</p>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-muted-foreground">Subject</label>
                <select
                  value={subject}
                  onChange={(e) => {
                    const next = e.target.value;
                    setSubject(next);
                    const suggestions = QUICK_TOPICS[next];
                    if (suggestions?.length) setTopic(suggestions[0]);
                  }}
                  className="w-full rounded-xl border border-border bg-background px-3 py-2.5 text-sm font-medium text-foreground"
                >
                  {SUBJECT_LIST.map((s) => (
                    <option key={s} value={s}>
                      {s}
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-muted-foreground">
                  {mode === 'exam' ? 'Exam Duration' : mode === 'mcq' ? 'Seconds / Question' : 'Competition Language'}
                </label>
                {mode === 'mcq' ? (
                  <select
                    value={questionTimerSec}
                    onChange={(e) => setQuestionTimerSec(Number(e.target.value))}
                    className="w-full rounded-xl border border-border bg-background px-3 py-2.5 text-sm font-medium text-foreground tabular-nums"
                  >
                    <option value={15}>15 seconds (Blitz)</option>
                    <option value={20}>20 seconds (Standard)</option>
                    <option value={30}>30 seconds (Calculated)</option>
                  </select>
                ) : mode === 'exam' ? (
                  <div className="w-full rounded-xl border border-border bg-muted/40 px-3 py-2.5 text-sm font-medium text-foreground tabular-nums">
                    25 Minutes · Sec A + B + C
                  </div>
                ) : (
                  <div className="w-full rounded-xl border border-border bg-muted/40 px-3 py-2.5 text-sm font-medium text-foreground tabular-nums">
                    3 Oral Viva Questions (30 pts)
                  </div>
                )}
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-muted-foreground">Language</label>
                <select
                  value={battleLang}
                  onChange={(e) => setBattleLang(e.target.value as AppLanguage)}
                  className="w-full rounded-xl border border-border bg-background px-3 py-2.5 text-sm font-medium text-foreground"
                >
                  {LANGUAGE_OPTIONS.map((opt) => (
                    <option key={opt.code} value={opt.code}>
                      {opt.nativeLabel}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="space-y-2">
              <label htmlFor="compete-topic" className="text-xs font-semibold text-muted-foreground">
                Chapter or Topic
              </label>
              <input
                id="compete-topic"
                type="text"
                value={topic}
                onChange={(e) => setTopic(e.target.value)}
                placeholder="e.g. Kirchhoff Laws, Trigonometry, Cell Organelles"
                className="w-full rounded-xl border border-border bg-background px-3.5 py-2.5 text-sm font-medium text-foreground"
              />
              <div className="flex flex-wrap gap-2">
                {(QUICK_TOPICS[subject] || []).map((t) => (
                  <button
                    key={t}
                    type="button"
                    onClick={() => setTopic(t)}
                    className="px-2.5 py-1 rounded-lg bg-muted hover:bg-muted/80 text-[11px] font-medium text-foreground cursor-pointer"
                  >
                    {t}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-1.5">
              <label htmlFor="compete-notes" className="text-xs font-semibold text-muted-foreground">
                Optional Shared Notes / Syllabus Scope (used across MCQs, Exam &amp; Interview)
              </label>
              <textarea
                id="compete-notes"
                rows={3}
                value={notesText}
                onChange={(e) => setNotesText(e.target.value)}
                placeholder="Paste formulas, notes, or key points so everyone competes on your exact chapter..."
                className="w-full rounded-xl border border-border bg-background px-3.5 py-2.5 text-sm text-foreground resize-none"
              />
            </div>

            {errorMsg && (
              <div className="p-3.5 rounded-xl bg-rose-500/10 border border-rose-500/20 text-rose-700 dark:text-rose-300 text-xs font-medium">
                {errorMsg}
              </div>
            )}

            <button
              type="button"
              onClick={handleCreateRoom}
              disabled={creatingRoom}
              className="px-6 py-3.5 rounded-xl bg-primary text-primary-foreground font-semibold text-sm flex items-center gap-2 hover:bg-primary/90 disabled:opacity-50 cursor-pointer"
            >
              {creatingRoom ? (
                <>
                  <Loader2 size={17} className="animate-spin" />
                  <span>Building Shared {MODE_META[mode].shortLabel} Room...</span>
                </>
              ) : (
                <>
                  <Swords size={17} />
                  <span>Create 4-Digit {MODE_META[mode].shortLabel} Room</span>
                </>
              )}
            </button>
          </section>
        ) : (
          <section className="bg-card border border-border rounded-2xl p-6 md:p-8 space-y-5 max-w-lg">
            <div className="space-y-1.5">
              <h2 className="text-lg font-bold text-foreground">Join a Classmate&apos;s Room</h2>
              <p className="text-xs text-muted-foreground">
                Ask the host for the 4-digit room code. Unlimited classmates can join the same room and rank on one live leaderboard.
              </p>
            </div>

            <div className="flex flex-col sm:flex-row gap-3">
              <input
                type="text"
                inputMode="numeric"
                maxLength={4}
                value={joinCodeInput}
                onChange={(e) => setJoinCodeInput(e.target.value.replace(/\D/g, '').slice(0, 4))}
                placeholder="4-digit code (e.g. 4821)"
                className="flex-1 rounded-xl border border-border bg-background px-4 py-3 text-lg font-extrabold tracking-[0.25em] text-center text-foreground tabular-nums"
              />
              <button
                type="button"
                onClick={() => handleJoinRoom()}
                disabled={joiningRoom || joinCodeInput.length !== 4}
                className="px-6 py-3 rounded-xl bg-primary text-primary-foreground font-semibold text-sm flex items-center justify-center gap-2 hover:bg-primary/90 disabled:opacity-50 cursor-pointer"
              >
                {joiningRoom ? <Loader2 size={16} className="animate-spin" /> : <LogIn size={16} />}
                <span>Join Room</span>
              </button>
            </div>

            {errorMsg && (
              <div className="p-3.5 rounded-xl bg-rose-500/10 border border-rose-500/20 text-rose-700 dark:text-rose-300 text-xs font-medium">
                {errorMsg}
              </div>
            )}
          </section>
        )}

        {/* Recent Rooms List */}
        <section className="bg-card border border-border rounded-2xl p-6 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-base font-bold text-foreground">Your Recent Compete Rooms</h2>
            {loadingRecent && <Loader2 size={15} className="animate-spin text-muted-foreground" />}
          </div>
          {recentRooms.length === 0 ? (
            <p className="text-xs text-muted-foreground">
              No active competition rooms yet. Create one above or join with a friend&apos;s 4-digit code.
            </p>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {recentRooms.map((r) => {
                const rMode = MODE_META[r.mode || 'mcq'];
                return (
                  <div
                    key={r.roomCode}
                    className="p-4 rounded-xl bg-muted/30 border border-border flex items-center justify-between gap-3"
                  >
                    <div className="min-w-0 space-y-1">
                      <div className="flex items-center gap-2 text-xs">
                        <span className="font-mono font-extrabold text-primary">#{r.roomCode}</span>
                        <span className="text-[11px] font-semibold px-2 py-0.5 rounded-md bg-primary/10 text-primary">
                          {rMode.shortLabel}
                        </span>
                        <span className="uppercase tracking-wider font-semibold text-muted-foreground">
                          {r.status}
                        </span>
                      </div>
                      <p className="text-sm font-bold text-foreground truncate">
                        {r.subject} · {r.topic}
                      </p>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => void handleJoinRoom(r.roomCode)}
                        className="px-3 py-1.5 rounded-lg bg-primary text-primary-foreground text-xs font-semibold hover:bg-primary/90 cursor-pointer"
                      >
                        Open
                      </button>
                      {r.hostId === user?.uid && (
                        <button
                          type="button"
                          onClick={() => handleDeleteRoom(r.roomCode)}
                          title="Delete room"
                          className="p-1.5 rounded-lg text-muted-foreground hover:text-rose-500 hover:bg-rose-500/10 cursor-pointer"
                        >
                          <Trash2 size={14} />
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </div>
    );
  }

  // ==================== INSIDE ROOM VIEW ====================
  const modeMeta = MODE_META[room.mode];

  return (
    <div className="max-w-5xl mx-auto space-y-6 pb-12">
      {/* Compact Room Header */}
      <header className="flex flex-wrap items-center justify-between gap-4 border-b border-border pb-5">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2 text-xs font-semibold text-muted-foreground">
            <span className="font-mono text-primary font-bold">ROOM #{room.roomCode}</span>
            <span aria-hidden="true">·</span>
            <span className="text-foreground font-bold">{modeMeta.label}</span>
            <span aria-hidden="true">·</span>
            <span>{room.subject}</span>
            <span aria-hidden="true">·</span>
            <span className="tabular-nums">{participants.length} Joined</span>
          </div>
          <h1 className="text-2xl font-bold text-foreground">{room.topic}</h1>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => {
              void navigator.clipboard.writeText(room.roomCode);
              showToast({ variant: 'success', title: 'Code Copied', message: `Room ${room.roomCode} copied.` });
            }}
            className="px-3.5 py-2 rounded-xl border border-border bg-card text-xs font-semibold text-foreground flex items-center gap-1.5 hover:bg-muted cursor-pointer"
          >
            <Copy size={13} />
            <span>Copy {room.roomCode}</span>
          </button>
          <button
            type="button"
            onClick={() => {
              stopSpeech();
              setActiveRoomCode(null);
              setRoom(null);
              setParticipants([]);
            }}
            className="px-3.5 py-2 rounded-xl border border-border bg-card text-xs font-semibold text-muted-foreground hover:text-foreground cursor-pointer"
          >
            Leave Room
          </button>
        </div>
      </header>

      {errorMsg && (
        <div className="p-3.5 rounded-xl bg-rose-500/10 border border-rose-500/20 text-rose-700 dark:text-rose-300 text-xs font-medium">
          {errorMsg}
        </div>
      )}

      {/* WAITING LOBBY: MULTI-STUDENT ROSTER */}
      {room.status === 'waiting' && (
        <section className="bg-card border border-border rounded-2xl p-6 md:p-8 space-y-6">
          <div className="grid grid-cols-1 md:grid-cols-12 gap-6 items-center">
            <div className="md:col-span-5 p-6 rounded-2xl bg-muted/40 border border-border text-center space-y-2">
              <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                Share 4-Digit Room Code
              </p>
              <p className="text-5xl font-black tracking-[0.22em] text-primary tabular-nums">
                {room.roomCode}
              </p>
              <p className="text-xs text-muted-foreground pt-1">
                {modeMeta.label} · {room.subject}
              </p>
            </div>

            <div className="md:col-span-7 space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-bold text-foreground flex items-center gap-2">
                  <Users size={16} className="text-primary" />
                  <span>Joined Competitors ({participants.length})</span>
                </h2>
                <span className="text-xs text-muted-foreground">Live classroom roster</span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 max-h-56 overflow-y-auto">
                {participants.map((p, idx) => (
                  <div
                    key={p.uid}
                    className="p-3 rounded-xl bg-muted/30 border border-border flex items-center justify-between gap-2"
                  >
                    <div className="min-w-0">
                      <p className="text-sm font-bold text-foreground truncate">
                        {p.displayName} {p.uid === user?.uid ? '(You)' : ''}
                      </p>
                      <p className="text-[11px] text-muted-foreground">
                        {p.uid === room.hostId ? 'Room Host' : `Competitor #${idx + 1}`}
                      </p>
                    </div>
                    <CheckCircle2 size={16} className="text-emerald-500 shrink-0" />
                  </div>
                ))}
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-4 border-t border-border">
            <p className="text-xs text-muted-foreground">
              {participants.length < 2
                ? 'Waiting for classmates to enter the code — or start anytime.'
                : `${participants.length} students ready in room.`}
            </p>
            {isHost ? (
              <button
                type="button"
                onClick={handleStartCompetition}
                disabled={startingMatch || participants.length === 0}
                className="px-6 py-3 rounded-xl bg-primary text-primary-foreground font-semibold text-sm flex items-center gap-2 hover:bg-primary/90 disabled:opacity-50 cursor-pointer"
              >
                {startingMatch ? <Loader2 size={16} className="animate-spin" /> : <Play size={16} />}
                <span>Start {modeMeta.shortLabel} Competition ({participants.length})</span>
              </button>
            ) : (
              <div className="px-4 py-2.5 rounded-xl bg-muted text-xs font-semibold text-muted-foreground inline-flex items-center gap-2">
                <Loader2 size={14} className="animate-spin text-primary" />
                <span>Waiting for {room.hostName} to start...</span>
              </div>
            )}
          </div>
        </section>
      )}

      {/* LIVE MULTI-STUDENT LEADERBOARD STRIP (SHOWN DURING ACTIVE) */}
      {room.status === 'active' && (
        <section className="bg-card border border-border rounded-2xl p-4 sm:p-5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-xs font-bold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
              <Trophy size={14} className="text-amber-500" />
              <span>Live Multi-Student Leaderboard ({participants.length})</span>
            </h2>
            {isHost && (allFinished || mode !== 'mcq') && (
              <button
                type="button"
                onClick={handleFinalizeCompetition}
                className="px-3 py-1.5 rounded-lg bg-primary text-primary-foreground text-xs font-semibold hover:bg-primary/90 cursor-pointer"
              >
                Finalize &amp; Show Results
              </button>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
            {sortedStandings.map((p, rank) => {
              const pct = p.totalItems > 0 ? Math.round((p.answeredCount / p.totalItems) * 100) : 0;
              const isMe = p.uid === user?.uid;
              return (
                <div
                  key={p.uid}
                  className={`p-3 rounded-xl border space-y-1.5 ${
                    isMe ? 'border-primary/50 bg-primary/5' : 'border-border bg-muted/20'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="font-bold text-foreground truncate">
                      #{rank + 1} · {p.displayName} {isMe ? '(You)' : ''}
                    </span>
                    <span className="font-extrabold text-primary tabular-nums shrink-0">
                      {p.score}/{p.maxScore}
                    </span>
                  </div>
                  <div className="h-1.5 rounded-full bg-muted overflow-hidden">
                    <div className="h-full bg-primary transition-all" style={{ width: `${pct}%` }} />
                  </div>
                  <p className="text-[11px] text-muted-foreground tabular-nums">
                    {p.completed
                      ? `Completed (${formatDurationMs(p.finishedAtMs)})`
                      : `Progress: ${p.answeredCount}/${p.totalItems}`}
                  </p>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* ACTIVE MODE 1: MCQS */}
      {room.status === 'active' && room.mode === 'mcq' && (
        <div>
          {!myParticipant?.completed && activeMcq ? (
            <div dir={isRtl ? 'rtl' : 'ltr'} className="bg-card border border-border rounded-2xl p-6 md:p-8 space-y-6">
              <div className="flex items-center justify-between gap-3 border-b border-border pb-4" dir="ltr">
                <span className="text-xs font-bold text-muted-foreground tabular-nums">
                  Question {mcqIndex + 1} of {totalMcqs}
                </span>
                <span
                  className={`inline-flex items-center gap-1.5 text-sm font-bold tabular-nums ${
                    timeLeft <= 5 ? 'text-rose-600 dark:text-rose-400' : 'text-foreground'
                  }`}
                >
                  <Clock size={15} />
                  <span>{timeLeft}s</span>
                </span>
              </div>

              <h2 className="text-xl md:text-2xl font-bold text-foreground leading-snug">
                {activeMcq.question}
              </h2>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                {activeMcq.options.map((opt, idx) => {
                  const isPicked = selectedChoice === idx;
                  return (
                    <button
                      key={idx}
                      type="button"
                      disabled={submittingAnswer}
                      onClick={() => commitMcqAnswer(idx)}
                      className={`text-left p-4 rounded-xl border transition-all flex items-start gap-3 cursor-pointer ${
                        isPicked
                          ? 'border-primary bg-primary/10 text-foreground'
                          : 'border-border bg-background hover:bg-muted/60 text-foreground'
                      } disabled:opacity-60`}
                    >
                      <span className="w-7 h-7 rounded-lg bg-muted flex items-center justify-center text-xs font-bold shrink-0 tabular-nums">
                        {String.fromCharCode(65 + idx)}
                      </span>
                      <span className="text-sm font-medium leading-snug">{opt}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          ) : (
            <div className="bg-card border border-border rounded-2xl p-8 text-center space-y-4">
              <CheckCircle2 size={32} className="text-emerald-500 mx-auto" />
              <div className="space-y-1">
                <h2 className="text-xl font-bold text-foreground">
                  MCQs Complete! Score: {myParticipant?.score ?? 0} / {myParticipant?.maxScore ?? totalMcqs}
                </h2>
                <p className="text-xs text-muted-foreground">
                  {allFinished
                    ? 'All classmates finished!'
                    : 'Other classmates are still finishing. Leaderboard updates live above.'}
                </p>
              </div>
              {isHost && (
                <button
                  type="button"
                  onClick={handleFinalizeCompetition}
                  className="px-5 py-2.5 rounded-xl bg-primary text-primary-foreground text-xs font-semibold hover:bg-primary/90 cursor-pointer"
                >
                  Open Final Rankings &amp; Joint Explanations
                </button>
              )}
            </div>
          )}
        </div>
      )}

      {/* ACTIVE MODE 2: BOARD EXAM COMPETITION */}
      {room.status === 'active' && room.mode === 'exam' && room.examPaper && (
        <div className="space-y-6">
          {!myParticipant?.completed ? (
            <div dir={isRtl ? 'rtl' : 'ltr'} className="bg-card border border-border rounded-2xl p-6 md:p-8 space-y-8">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border pb-4" dir="ltr">
                <div>
                  <h2 className="text-lg font-bold text-foreground">{room.examPaper.title}</h2>
                  <p className="text-xs text-muted-foreground">
                    Total Marks: {room.examPaper.totalMarks} · Section A + Section B + Section C
                  </p>
                </div>
                <span
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border text-sm font-bold tabular-nums ${
                    examSecondsRemaining <= 120
                      ? 'border-rose-500/40 bg-rose-500/10 text-rose-600 dark:text-rose-400'
                      : 'border-border bg-muted/40 text-foreground'
                  }`}
                >
                  <Clock size={15} />
                  <span>{formatClockSeconds(examSecondsRemaining)}</span>
                </span>
              </div>

              {/* Section A */}
              <div className="space-y-4">
                <h3 className="text-sm font-bold uppercase tracking-wider text-primary">
                  Section A — Multiple Choice ({totalExamMcqs} Marks)
                </h3>
                <div className="space-y-4">
                  {room.examPaper.sectionA.map((q, qIdx) => (
                    <div key={q.id} className="p-4 rounded-xl bg-muted/25 border border-border space-y-3">
                      <p className="text-sm font-bold text-foreground">
                        {qIdx + 1}. {q.question}
                      </p>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        {q.options.map((opt, optIdx) => {
                          const picked = examSecAAnswers[q.id] === optIdx;
                          return (
                            <button
                              key={optIdx}
                              type="button"
                              onClick={() => setExamSecAAnswers((prev) => ({ ...prev, [q.id]: optIdx }))}
                              className={`text-left px-3 py-2.5 rounded-lg border text-xs font-medium transition-all cursor-pointer ${
                                picked
                                  ? 'border-primary bg-primary/10 text-foreground'
                                  : 'border-border bg-background hover:bg-muted/50 text-foreground'
                              }`}
                            >
                              <strong className="mr-1.5">{String.fromCharCode(65 + optIdx)}.</strong>
                              {opt}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              {/* Section B */}
              <div className="space-y-4">
                <h3 className="text-sm font-bold uppercase tracking-wider text-primary">
                  Section B — Short Answer Questions
                </h3>
                <div className="space-y-4">
                  {room.examPaper.sectionB.map((q, idx) => (
                    <div key={q.id} className="p-4 rounded-xl bg-muted/25 border border-border space-y-2">
                      <div className="flex items-start justify-between gap-2">
                        <p className="text-sm font-bold text-foreground">
                          Q{idx + 1}. {q.question}
                        </p>
                        <span className="text-xs font-bold text-primary shrink-0 tabular-nums">
                          {q.marks} Marks
                        </span>
                      </div>
                      <textarea
                        rows={3}
                        value={examSecBAnswers[q.id] || ''}
                        onChange={(e) => setExamSecBAnswers((prev) => ({ ...prev, [q.id]: e.target.value }))}
                        placeholder="Write concise formulas, reasoning, and SI units..."
                        className="w-full rounded-xl border border-border bg-background px-3 py-2 text-xs text-foreground resize-y"
                      />
                    </div>
                  ))}
                </div>
              </div>

              {/* Section C */}
              <div className="space-y-3">
                <div className="flex items-start justify-between gap-2">
                  <h3 className="text-sm font-bold uppercase tracking-wider text-primary">
                    Section C — Detailed Descriptive / Numerical
                  </h3>
                  <span className="text-xs font-bold text-primary tabular-nums">
                    {room.examPaper.sectionC.marks} Marks
                  </span>
                </div>
                <div className="p-4 rounded-xl bg-muted/25 border border-border space-y-3">
                  <p className="text-sm font-bold text-foreground">{room.examPaper.sectionC.question}</p>
                  <textarea
                    rows={5}
                    value={examSecCAnswer}
                    onChange={(e) => setExamSecCAnswer(e.target.value)}
                    placeholder="Write full derivation, steps, diagram points, or final conclusion..."
                    className="w-full rounded-xl border border-border bg-background px-3 py-2.5 text-sm text-foreground resize-y"
                  />
                </div>
              </div>

              <button
                type="button"
                disabled={examGrading}
                onClick={handleSubmitExamCompete}
                className="w-full sm:w-auto px-6 py-3.5 rounded-xl bg-primary text-primary-foreground font-semibold text-sm flex items-center justify-center gap-2 hover:bg-primary/90 disabled:opacity-50 cursor-pointer"
              >
                {examGrading ? (
                  <>
                    <Loader2 size={16} className="animate-spin" />
                    <span>Examiner Grading Paper...</span>
                  </>
                ) : (
                  <>
                    <Send size={16} />
                    <span>Submit Exam for Live Ranking</span>
                  </>
                )}
              </button>
            </div>
          ) : (
            <div className="bg-card border border-border rounded-2xl p-6 md:p-8 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="text-xl font-bold text-foreground">
                    Paper Submitted · {myParticipant.score} / {myParticipant.maxScore}
                  </h2>
                  <p className="text-xs text-muted-foreground mt-0.5">{myParticipant.summaryNote}</p>
                </div>
                {isHost && (
                  <button
                    type="button"
                    onClick={handleFinalizeCompetition}
                    className="px-4 py-2 rounded-xl bg-primary text-primary-foreground text-xs font-semibold hover:bg-primary/90 cursor-pointer"
                  >
                    Finalize Competition
                  </button>
                )}
              </div>
              {myExamResult && (
                <div className="p-4 rounded-xl bg-muted/30 border border-border text-xs space-y-2">
                  <p className="font-bold text-foreground">
                    Section A: {myExamResult.sectionAEarned}/{myExamResult.sectionAMax} · Section C:{' '}
                    {myExamResult.sectionCResult.earned}/{myExamResult.sectionCResult.max}
                  </p>
                  <p className="text-muted-foreground">{myExamResult.examinerSummary}</p>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* ACTIVE MODE 3: LIVE ORAL INTERVIEW / VIVA */}
      {room.status === 'active' && room.mode === 'interview' && room.interviewPack && (
        <div className="space-y-6">
          {!myParticipant?.completed && activeInterviewQ ? (
            <div className="bg-card border border-border rounded-2xl p-6 md:p-8 space-y-6">
              {/* Interactive Examiner Interface */}
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-border pb-5">
                <div className="flex items-center gap-4">
                  <div className="relative w-16 h-16 rounded-2xl bg-slate-900 border border-sky-400/40 flex items-center justify-center shrink-0">
                    {isSpeakingPrompt && (
                      <span className="absolute inset-0 rounded-2xl border-2 border-sky-400 animate-ping opacity-35" />
                    )}
                    <div className="flex items-center gap-2">
                      <span
                        className={`w-3 h-3 rounded-full ${
                          isSpeakingPrompt
                            ? 'bg-sky-400 animate-pulse'
                            : isRecordingVoice
                              ? 'bg-rose-400 animate-pulse'
                              : 'bg-emerald-400'
                        }`}
                      />
                      <span
                        className={`w-3 h-3 rounded-full ${
                          isSpeakingPrompt
                            ? 'bg-sky-400 animate-pulse'
                            : isRecordingVoice
                              ? 'bg-rose-400 animate-pulse'
                              : 'bg-emerald-400'
                        }`}
                      />
                    </div>
                  </div>
                  <div className="space-y-1">
                    <p className="text-xs font-bold uppercase tracking-wider text-primary tabular-nums">
                      Oral Interview · Question {interviewIndex + 1} of {interviewQuestions.length}
                    </p>
                    <p className="text-xs text-muted-foreground">{room.interviewPack.topicSummary}</p>
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => void speakPrompt(activeInterviewQ, room.language)}
                    className="px-3 py-1.5 rounded-xl border border-border bg-muted/40 text-xs font-semibold flex items-center gap-1.5 hover:bg-muted cursor-pointer"
                  >
                    <Volume2 size={14} />
                    <span>Repeat Question</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      if (!voiceMuted) stopSpeech();
                      setVoiceMuted((m) => !m);
                    }}
                    className="p-2 rounded-xl border border-border bg-card text-muted-foreground hover:text-foreground cursor-pointer"
                    title={voiceMuted ? 'Unmute examiner' : 'Mute examiner'}
                  >
                    {voiceMuted ? <VolumeX size={15} /> : <Volume2 size={15} />}
                  </button>
                </div>
              </div>

              <div dir={isRtl ? 'rtl' : 'ltr'} className="p-5 rounded-2xl bg-muted/35 border border-border">
                <h2 className="text-lg md:text-xl font-bold text-foreground leading-snug">
                  {activeInterviewQ}
                </h2>
              </div>

              {/* Answer Controls: Mic OR Text */}
              <div className="space-y-4">
                <div className="flex flex-wrap items-center gap-3">
                  <button
                    type="button"
                    disabled={interviewEvaluating}
                    onClick={toggleVoiceRecording}
                    className={`px-5 py-3 rounded-xl text-xs font-bold flex items-center gap-2 transition-all cursor-pointer ${
                      isRecordingVoice
                        ? 'bg-rose-600 text-white hover:bg-rose-500'
                        : 'bg-primary text-primary-foreground hover:bg-primary/90'
                    } disabled:opacity-50`}
                  >
                    {isRecordingVoice ? <Square size={14} /> : <Mic size={15} />}
                    <span>
                      {isRecordingVoice ? 'Stop & Submit Voice Answer' : 'Record Spoken Answer'}
                    </span>
                  </button>
                  {interviewEvaluating && (
                    <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-primary">
                      <Loader2 size={14} className="animate-spin" />
                      <span>Examiner grading your answer...</span>
                    </span>
                  )}
                </div>

                <div className="flex flex-col sm:flex-row gap-2.5">
                  <textarea
                    rows={2}
                    dir={isRtl ? 'rtl' : 'ltr'}
                    value={interviewTextAnswer}
                    onChange={(e) => setInterviewTextAnswer(e.target.value)}
                    placeholder="Or type your oral response clearly here..."
                    className="flex-1 rounded-xl border border-border bg-background px-3.5 py-2.5 text-sm text-foreground resize-none"
                  />
                  <button
                    type="button"
                    disabled={interviewEvaluating || !interviewTextAnswer.trim()}
                    onClick={() => void submitInterviewResponse({ textAnswer: interviewTextAnswer.trim() })}
                    className="px-5 py-2.5 rounded-xl bg-emerald-600 text-white text-xs font-bold hover:bg-emerald-500 disabled:opacity-50 inline-flex items-center justify-center gap-1.5 shrink-0 cursor-pointer"
                  >
                    <Send size={14} />
                    <span>Submit Answer</span>
                  </button>
                </div>
              </div>

              {interviewResults.length > 0 && (
                <div className="pt-4 border-t border-border space-y-2">
                  <p className="text-xs font-bold text-muted-foreground">Latest Examiner Score</p>
                  {interviewResults.slice(-1).map((res, i) => (
                    <div key={i} className="p-3.5 rounded-xl bg-muted/30 border border-border text-xs space-y-1">
                      <p className="font-bold text-primary">
                        Score: {res.scoreOutOf10}/10 · {res.verdict}
                      </p>
                      <p className="text-foreground">{res.feedback}</p>
                    </div>
                  ))}
                </div>
              )}
            </div>
          ) : (
            <div className="bg-card border border-border rounded-2xl p-8 text-center space-y-4">
              <CheckCircle2 size={32} className="text-emerald-500 mx-auto" />
              <div className="space-y-1">
                <h2 className="text-xl font-bold text-foreground">
                  Interview Complete! Score: {myParticipant?.score ?? 0} / {myParticipant?.maxScore ?? 30}
                </h2>
                <p className="text-xs text-muted-foreground">
                  {allFinished
                    ? 'All classmates completed their oral interview!'
                    : 'Waiting for other competitors to complete their oral interview.'}
                </p>
              </div>
              {isHost && (
                <button
                  type="button"
                  onClick={handleFinalizeCompetition}
                  className="px-5 py-2.5 rounded-xl bg-primary text-primary-foreground text-xs font-semibold hover:bg-primary/90 cursor-pointer"
                >
                  Open Final Multi-Student Podium
                </button>
              )}
            </div>
          )}
        </div>
      )}

      {/* FINISHED: FINAL PODIUM & BREAKDOWN */}
      {room.status === 'finished' && (
        <div className="space-y-6">
          <div className="bg-card border border-border rounded-2xl p-6 md:p-8 space-y-6">
            <div className="flex flex-wrap items-center justify-between gap-4 border-b border-border pb-5">
              <div className="flex items-center gap-3">
                <div className="w-12 h-12 rounded-2xl bg-amber-500/10 text-amber-600 dark:text-amber-400 flex items-center justify-center">
                  <Trophy size={26} />
                </div>
                <div>
                  <p className="text-xs font-semibold text-muted-foreground">
                    Final {modeMeta.label} Standings ({sortedStandings.length} Competitors)
                  </p>
                  <h2 className="text-2xl font-bold text-foreground">
                    {winnerLeader ? `${winnerLeader.displayName} Leads!` : 'Competition Complete'}
                  </h2>
                </div>
              </div>

              <button
                type="button"
                onClick={() => {
                  setActiveRoomCode(null);
                  setRoom(null);
                  setParticipants([]);
                  void loadRecentRooms();
                }}
                className="px-4 py-2.5 rounded-xl bg-primary text-primary-foreground text-xs font-semibold flex items-center gap-1.5 hover:bg-primary/90 cursor-pointer"
              >
                <RotateCcw size={14} />
                <span>Start New Competition</span>
              </button>
            </div>

            <div className="space-y-2.5">
              {sortedStandings.map((p, rank) => (
                <div
                  key={p.uid}
                  className={`p-4 rounded-xl border flex flex-wrap items-center justify-between gap-3 ${
                    rank === 0 ? 'border-amber-500/40 bg-amber-500/5' : 'border-border bg-muted/25'
                  }`}
                >
                  <div className="space-y-0.5 min-w-0">
                    <p className="text-sm font-bold text-foreground flex items-center gap-2">
                      {rank === 0 && <Crown size={15} className="text-amber-500 shrink-0" />}
                      <span>
                        Rank #{rank + 1} · {p.displayName} {p.uid === user?.uid ? '(You)' : ''}
                      </span>
                    </p>
                    <p className="text-xs text-muted-foreground truncate max-w-xl">
                      {p.summaryNote || `${p.answeredCount}/${p.totalItems} completed`} · Time:{' '}
                      {formatDurationMs(p.finishedAtMs)}
                    </p>
                  </div>
                  <span className="text-2xl font-extrabold text-primary tabular-nums">
                    {p.score}/{p.maxScore}
                  </span>
                </div>
              ))}
            </div>
          </div>

          {/* Joint Review for MCQ Mode */}
          {room.mode === 'mcq' && room.questions.length > 0 && (
            <div dir={isRtl ? 'rtl' : 'ltr'} className="bg-card border border-border rounded-2xl p-6 md:p-8 space-y-5">
              <h3 className="text-lg font-bold text-foreground">
                Post-Competition Answer &amp; Explanation Review ({room.questions.length} MCQs)
              </h3>
              <div className="divide-y divide-border">
                {room.questions.map((q, idx) => {
                  const myChoice = myParticipant?.mcqAnswers?.[idx] ?? -1;
                  const iGotIt = myChoice === q.correctIndex;
                  return (
                    <div key={idx} className="py-4 first:pt-0 last:pb-0 space-y-2.5">
                      <p className="text-sm font-bold text-foreground">
                        Q{idx + 1}. {q.question}
                      </p>
                      <div className="flex flex-wrap items-center gap-2 text-xs">
                        <span
                          className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border font-medium ${
                            iGotIt
                              ? 'border-emerald-500/30 bg-emerald-500/5 text-emerald-700 dark:text-emerald-300'
                              : 'border-rose-500/30 bg-rose-500/5 text-rose-700 dark:text-rose-300'
                          }`}
                        >
                          {iGotIt ? <CheckCircle2 size={14} /> : <XCircle size={14} />}
                          <span>
                            Your answer: {myChoice >= 0 ? q.options[myChoice] || 'Answered' : 'Timed Out'}
                          </span>
                        </span>
                        <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-muted border border-border font-semibold text-foreground">
                          Correct: {q.options[q.correctIndex]}
                        </span>
                      </div>
                      <p className="text-xs text-muted-foreground leading-relaxed">{q.explanation}</p>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
