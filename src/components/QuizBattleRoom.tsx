import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  CheckCircle2,
  Clock,
  Copy,
  Crown,
  Loader2,
  LogIn,
  Play,
  Plus,
  RotateCcw,
  Swords,
  Trash2,
  Trophy,
  Users,
  XCircle,
  BookmarkPlus,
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
import { aiService, type QuizBattleQuestion } from '../services/ai';
import { learningDataService } from '../services/learningData';
import { showToast } from '../lib/toastBus';

interface QuizBattleDoc {
  id: string;
  roomCode: string;
  subject: string;
  topic: string;
  language: AppLanguage;
  status: 'waiting' | 'active' | 'finished';
  hostId: string;
  hostName: string;
  hostScore: number;
  hostAnswered: number;
  hostAnswers: number[];
  hostFinishedAtMs: number;
  guestId: string;
  guestName: string;
  guestScore: number;
  guestAnswered: number;
  guestAnswers: number[];
  guestFinishedAtMs: number;
  questions: QuizBattleQuestion[];
  questionDurationSeconds: number;
  startedAtMs: number;
  createdAt?: unknown;
  updatedAt?: unknown;
}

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

export default function QuizBattleRoom() {
  const { user, profile } = useAuth();
  const { language } = useLanguage();

  const [lobbyTab, setLobbyTab] = useState<'create' | 'join'>('create');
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
  const [room, setRoom] = useState<QuizBattleDoc | null>(null);
  const [recentRooms, setRecentRooms] = useState<QuizBattleDoc[]>([]);
  const [loadingRecent, setLoadingRecent] = useState(false);

  const [selectedChoice, setSelectedChoice] = useState<number | null>(null);
  const [timeLeft, setTimeLeft] = useState<number>(20);
  const [savingBattleVault, setSavingBattleVault] = useState(false);
  const [battleVaultSaved, setBattleVaultSaved] = useState(false);
  const autoAdvanceLockRef = useRef<string>('');

  const playerName = useMemo(() => {
    const raw = profile?.displayName || user?.displayName || user?.email?.split('@')[0] || 'Student';
    return raw.trim().slice(0, 60) || 'Student';
  }, [profile?.displayName, user?.displayName, user?.email]);

  const loadRecentRooms = async () => {
    if (!user) return;
    setLoadingRecent(true);
    try {
      const hostedQ = query(collection(db, 'quizBattles'), where('hostId', '==', user.uid));
      const joinedQ = query(collection(db, 'quizBattles'), where('guestId', '==', user.uid));
      const [hostedSnap, joinedSnap] = await Promise.all([getDocs(hostedQ), getDocs(joinedQ)]);
      const merged = new Map<string, QuizBattleDoc>();
      hostedSnap.forEach((d) => merged.set(d.id, d.data() as QuizBattleDoc));
      joinedSnap.forEach((d) => merged.set(d.id, d.data() as QuizBattleDoc));
      const list = Array.from(merged.values()).slice(0, 8);
      setRecentRooms(list);
    } catch (err) {
      try {
        handleFirestoreError(err, OperationType.LIST, 'quizBattles');
      } catch {
        // Handled cleanly in UI
      }
    } finally {
      setLoadingRecent(false);
    }
  };

  useEffect(() => {
    void loadRecentRooms();
  }, [user?.uid]);

  // Real-time Firestore listener for the active 4-digit room
  useEffect(() => {
    if (!activeRoomCode || !user) return;
    const roomRef = doc(db, 'quizBattles', activeRoomCode);
    const unsub = onSnapshot(
      roomRef,
      (snap) => {
        if (!snap.exists()) {
          setRoom(null);
          setActiveRoomCode(null);
          setErrorMsg(`Room ${activeRoomCode} was closed by the host.`);
          return;
        }
        setRoom(snap.data() as QuizBattleDoc);
      },
      (err) => {
        try {
          handleFirestoreError(err, OperationType.GET, `quizBattles/${activeRoomCode}`);
        } catch (wrapped: any) {
          setErrorMsg(wrapped?.message || 'Lost live connection to quiz battle room.');
        }
      }
    );
    return () => unsub();
  }, [activeRoomCode, user]);

  const isHost = Boolean(room && user && room.hostId === user.uid);
  const isGuest = Boolean(room && user && room.guestId === user.uid);
  const myAnsweredCount = room ? (isHost ? room.hostAnswered : room.guestAnswered) : 0;
  const myScore = room ? (isHost ? room.hostScore : room.guestScore) : 0;
  const myAnswers = room ? (isHost ? room.hostAnswers : room.guestAnswers) : [];
  const myFinishedMs = room ? (isHost ? room.hostFinishedAtMs : room.guestFinishedAtMs) : 0;

  const oppName = room ? (isHost ? room.guestName : room.hostName) : '';
  const oppAnsweredCount = room ? (isHost ? room.guestAnswered : room.hostAnswered) : 0;
  const oppScore = room ? (isHost ? room.guestScore : room.hostScore) : 0;
  const oppFinishedMs = room ? (isHost ? room.guestFinishedAtMs : room.hostFinishedAtMs) : 0;

  const totalQuestions = room?.questions?.length || 10;
  const isSprintDoneForMe = Boolean(room && myAnsweredCount >= totalQuestions);
  const activeQuestion = room && room.status === 'active' && !isSprintDoneForMe ? room.questions[myAnsweredCount] : null;
  const isRtl = (room?.language || battleLang) === 'sd' || (room?.language || battleLang) === 'ur';

  // Per-question countdown timer during active sprint
  useEffect(() => {
    if (!room || room.status !== 'active' || isSprintDoneForMe) return;
    setSelectedChoice(null);
    setTimeLeft(room.questionDurationSeconds || 20);
    autoAdvanceLockRef.current = '';

    const interval = window.setInterval(() => {
      setTimeLeft((prev) => (prev > 0 ? prev - 1 : 0));
    }, 1000);
    return () => window.clearInterval(interval);
  }, [room?.roomCode, room?.status, myAnsweredCount, isSprintDoneForMe]);

  useEffect(() => {
    if (!room || room.status !== 'active' || isSprintDoneForMe || timeLeft > 0 || submittingAnswer) return;
    const lockKey = `${room.roomCode}:${myAnsweredCount}`;
    if (autoAdvanceLockRef.current === lockKey) return;
    autoAdvanceLockRef.current = lockKey;
    void commitAnswer(-1);
  }, [timeLeft, room?.status, isSprintDoneForMe, submittingAnswer]);

  const handleCreateRoom = async () => {
    if (!user) return;
    if (!user.emailVerified) {
      setErrorMsg('Please verify your email address before creating a multiplayer quiz room.');
      return;
    }
    const cleanTopic = topic.trim() || subject;
    setCreatingRoom(true);
    setErrorMsg(null);
    try {
      const generatedQuestions = await aiService.generateQuizBattleQuestions({
        subject,
        topic: cleanTopic,
        notesText: notesText.trim() || undefined,
        count: 10,
        language: battleLang,
      });

      if (!generatedQuestions.length) {
        throw new Error('Could not generate quiz questions. Please try again.');
      }

      let chosenCode = '';
      for (let attempt = 0; attempt < 10; attempt++) {
        const candidate = String(Math.floor(1000 + Math.random() * 9000));
        const existingSnap = await getDoc(doc(db, 'quizBattles', candidate));
        if (!existingSnap.exists()) {
          chosenCode = candidate;
          break;
        }
      }

      if (!chosenCode) {
        throw new Error('Unable to reserve a unique 4-digit room code. Please retry.');
      }

      const payload: QuizBattleDoc = {
        id: chosenCode,
        roomCode: chosenCode,
        subject,
        topic: cleanTopic.slice(0, 200),
        language: battleLang,
        status: 'waiting',
        hostId: user.uid,
        hostName: playerName,
        hostScore: 0,
        hostAnswered: 0,
        hostAnswers: [],
        hostFinishedAtMs: 0,
        guestId: '',
        guestName: '',
        guestScore: 0,
        guestAnswered: 0,
        guestAnswers: [],
        guestFinishedAtMs: 0,
        questions: generatedQuestions.slice(0, 10),
        questionDurationSeconds: questionTimerSec,
        startedAtMs: 0,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };

      await setDoc(doc(db, 'quizBattles', chosenCode), payload);
      setActiveRoomCode(chosenCode);
      void loadRecentRooms();
      showToast({
        variant: 'success',
        title: `Room ${chosenCode} Created`,
        message: 'Share this 4-digit code with a classmate to start your 1v1 sprint.',
      });
    } catch (err: any) {
      if (err?.code?.startsWith?.('permission') || err?.name === 'FirebaseError') {
        try {
          handleFirestoreError(err, OperationType.CREATE, 'quizBattles');
        } catch (wrapped: any) {
          setErrorMsg(wrapped?.message || 'Permission denied creating quiz room.');
        }
      } else {
        setErrorMsg(err?.message || 'Failed to create 1v1 battle room.');
      }
    } finally {
      setCreatingRoom(false);
    }
  };

  const handleJoinRoom = async (explicitCode?: string) => {
    if (!user) return;
    if (!user.emailVerified) {
      setErrorMsg('Please verify your email address before joining a quiz room.');
      return;
    }
    const cleanCode = (explicitCode ?? joinCodeInput).replace(/\D/g, '').slice(0, 4);
    if (!/^[0-9]{4}$/.test(cleanCode)) {
      setErrorMsg('Enter a valid 4-digit room code (e.g. 4829).');
      return;
    }

    setJoiningRoom(true);
    setErrorMsg(null);
    const roomRef = doc(db, 'quizBattles', cleanCode);
    try {
      const snap = await getDoc(roomRef);
      if (!snap.exists()) {
        setErrorMsg(`No battle room exists with code ${cleanCode}.`);
        return;
      }
      const data = snap.data() as QuizBattleDoc;

      if (data.hostId === user.uid || data.guestId === user.uid) {
        setActiveRoomCode(cleanCode);
        return;
      }

      if (data.status !== 'waiting' || data.guestId !== '') {
        setErrorMsg(`Room ${cleanCode} already has 2 players or has already started.`);
        return;
      }

      await updateDoc(roomRef, {
        guestId: user.uid,
        guestName: playerName,
        updatedAt: serverTimestamp(),
      });
      setActiveRoomCode(cleanCode);
      void loadRecentRooms();
    } catch (err: any) {
      try {
        handleFirestoreError(err, OperationType.UPDATE, `quizBattles/${cleanCode}`);
      } catch (wrapped: any) {
        setErrorMsg(wrapped?.message || 'Failed to join battle room.');
      }
    } finally {
      setJoiningRoom(false);
    }
  };

  const handleStartMatch = async () => {
    if (!room || !isHost || !room.guestId || room.status !== 'waiting') return;
    setStartingMatch(true);
    setErrorMsg(null);
    try {
      await updateDoc(doc(db, 'quizBattles', room.roomCode), {
        status: 'active',
        startedAtMs: Date.now(),
        updatedAt: serverTimestamp(),
      });
    } catch (err: any) {
      try {
        handleFirestoreError(err, OperationType.UPDATE, `quizBattles/${room.roomCode}`);
      } catch (wrapped: any) {
        setErrorMsg(wrapped?.message || 'Could not start match.');
      }
    } finally {
      setStartingMatch(false);
    }
  };

  const commitAnswer = async (choiceIdx: number) => {
    if (!room || !user || room.status !== 'active' || isSprintDoneForMe || submittingAnswer) return;
    if (!isHost && !isGuest) return;

    const currentQ = room.questions[myAnsweredCount];
    if (!currentQ) return;

    setSelectedChoice(choiceIdx);
    setSubmittingAnswer(true);
    setErrorMsg(null);

    const isCorrect = choiceIdx >= 0 && choiceIdx === currentQ.correctIndex;
    const nextScore = myScore + (isCorrect ? 1 : 0);
    const nextAnswered = myAnsweredCount + 1;
    const nextAnswers = [...myAnswers, choiceIdx];
    const finishedAll = nextAnswered >= totalQuestions;
    const elapsedMs = finishedAll
      ? Math.max(1000, Math.min(3600000, Date.now() - (room.startedAtMs || Date.now())))
      : 0;
    const bothFinished = finishedAll && oppFinishedMs > 0;

    try {
      const updatePayload = isHost
        ? {
            hostScore: nextScore,
            hostAnswered: nextAnswered,
            hostAnswers: nextAnswers,
            hostFinishedAtMs: elapsedMs,
            status: bothFinished ? 'finished' : 'active',
            updatedAt: serverTimestamp(),
          }
        : {
            guestScore: nextScore,
            guestAnswered: nextAnswered,
            guestAnswers: nextAnswers,
            guestFinishedAtMs: elapsedMs,
            status: bothFinished ? 'finished' : 'active',
            updatedAt: serverTimestamp(),
          };

      await updateDoc(doc(db, 'quizBattles', room.roomCode), updatePayload);
    } catch (err: any) {
      try {
        handleFirestoreError(err, OperationType.UPDATE, `quizBattles/${room.roomCode}`);
      } catch (wrapped: any) {
        setErrorMsg(wrapped?.message || 'Failed to sync answer.');
      }
    } finally {
      setSubmittingAnswer(false);
    }
  };

  const handleFinalizeReview = async () => {
    if (!room || !user || room.status !== 'active' || !isSprintDoneForMe) return;
    const safeFinishedMs = myFinishedMs > 0 ? myFinishedMs : Math.max(1000, Date.now() - (room.startedAtMs || Date.now()));
    try {
      const payload = isHost
        ? {
            hostScore: myScore,
            hostAnswered: myAnsweredCount,
            hostAnswers: myAnswers,
            hostFinishedAtMs: safeFinishedMs,
            status: 'finished',
            updatedAt: serverTimestamp(),
          }
        : {
            guestScore: myScore,
            guestAnswered: myAnsweredCount,
            guestAnswers: myAnswers,
            guestFinishedAtMs: safeFinishedMs,
            status: 'finished',
            updatedAt: serverTimestamp(),
          };
      await updateDoc(doc(db, 'quizBattles', room.roomCode), payload);
    } catch (err) {
      try {
        handleFirestoreError(err, OperationType.UPDATE, `quizBattles/${room.roomCode}`);
      } catch (wrapped: any) {
        setErrorMsg(wrapped?.message || 'Could not finalize battle.');
      }
    }
  };

  const handleDeleteRoom = async (code: string) => {
    if (!user) return;
    try {
      await deleteDoc(doc(db, 'quizBattles', code));
      if (activeRoomCode === code) {
        setActiveRoomCode(null);
        setRoom(null);
      }
      setRecentRooms((prev) => prev.filter((r) => r.roomCode !== code));
      showToast({ variant: 'success', title: 'Room Closed', message: `Deleted battle room ${code}.` });
    } catch (err) {
      try {
        handleFirestoreError(err, OperationType.DELETE, `quizBattles/${code}`);
      } catch (wrapped: any) {
        setErrorMsg(wrapped?.message || 'Could not delete room.');
      }
    }
  };

  const copyRoomCode = async (code: string) => {
    try {
      await navigator.clipboard.writeText(code);
      showToast({ variant: 'success', title: 'Code Copied', message: `Room code ${code} copied to clipboard.` });
    } catch {
      // Ignore clipboard failures
    }
  };

  const winnerLabel = useMemo(() => {
    if (!room || room.status !== 'finished') return '';
    if (room.hostScore > room.guestScore) return `${room.hostName} Wins!`;
    if (room.guestScore > room.hostScore) return `${room.guestName || 'Challenger'} Wins!`;
    if (room.hostFinishedAtMs > 0 && room.guestFinishedAtMs > 0) {
      if (room.hostFinishedAtMs < room.guestFinishedAtMs) return `${room.hostName} Wins on Speed Tiebreak!`;
      if (room.guestFinishedAtMs < room.hostFinishedAtMs) {
        return `${room.guestName || 'Challenger'} Wins on Speed Tiebreak!`;
      }
    }
    return 'Draw Match!';
  }, [room]);

  if (!room) {
    return (
      <div className="max-w-7xl mx-auto space-y-8">
        <header className="flex flex-col md:flex-row md:items-end justify-between gap-4 border-b border-border pb-6">
          <div className="space-y-1.5">
            <div className="flex items-center gap-2 text-xs font-semibold text-muted-foreground">
              <span>4-Digit Room Code</span>
              <span aria-hidden="true">·</span>
              <span>Real-Time 1v1 MCQ Sprint</span>
              <span aria-hidden="true">·</span>
              <span>Joint Explanation Review</span>
            </div>
            <h1 className="text-3xl md:text-4xl font-bold tracking-tight text-foreground">
              1v1 Quiz Battle Rooms
            </h1>
            <p className="text-sm text-muted-foreground max-w-2xl">
              Challenge a classmate in real time using a 4-digit room code. Race through the exact same 10-question sprint with live synced scores and review every answer explanation together afterward.
            </p>
          </div>

          <div className="flex items-center gap-1 p-1 bg-muted rounded-xl border border-border self-start">
            <button
              type="button"
              onClick={() => {
                setLobbyTab('create');
                setErrorMsg(null);
              }}
              className={`px-4 py-2 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0 ${
                lobbyTab === 'create' ? 'bg-card text-foreground shadow-sm border border-border/60' : 'text-muted-foreground'
              }`}
            >
              Create 4-Digit Room
            </button>
            <button
              type="button"
              onClick={() => {
                setLobbyTab('join');
                setErrorMsg(null);
              }}
              className={`px-4 py-2 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0 ${
                lobbyTab === 'join' ? 'bg-card text-foreground shadow-sm border border-border/60' : 'text-muted-foreground'
              }`}
            >
              Join by Room Code
            </button>
          </div>
        </header>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
          <section className="lg:col-span-7 bg-card border border-border rounded-2xl p-6 space-y-6">
            {lobbyTab === 'create' ? (
              <>
                <div className="flex items-center justify-between gap-2">
                  <h2 className="text-lg font-bold text-foreground">Host a 10-Question Sprint</h2>
                  <div className="flex items-center gap-1 p-1 bg-muted rounded-lg border border-border">
                    {LANGUAGE_OPTIONS.slice(0, 3).map((opt) => (
                      <button
                        key={opt.code}
                        type="button"
                        onClick={() => setBattleLang(opt.code)}
                        className={`px-2.5 py-1 text-xs font-semibold rounded-md transition-colors ${
                          battleLang === opt.code ? 'bg-card text-foreground shadow-sm' : 'text-muted-foreground'
                        }`}
                      >
                        {opt.nativeLabel}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div className="space-y-1.5">
                    <label htmlFor="battle-subject" className="text-xs font-semibold text-muted-foreground">
                      Subject
                    </label>
                    <select
                      id="battle-subject"
                      value={subject}
                      onChange={(e) => {
                        const nextSub = e.target.value;
                        setSubject(nextSub);
                        setTopic(QUICK_TOPICS[nextSub]?.[0] || nextSub);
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
                    <label htmlFor="battle-timer" className="text-xs font-semibold text-muted-foreground">
                      Timer per Question
                    </label>
                    <select
                      id="battle-timer"
                      value={questionTimerSec}
                      onChange={(e) => setQuestionTimerSec(Number(e.target.value))}
                      className="w-full rounded-xl border border-border bg-background px-3 py-2.5 text-sm font-medium text-foreground tabular-nums"
                    >
                      <option value={15}>15 seconds (Blitz)</option>
                      <option value={20}>20 seconds (Standard)</option>
                      <option value={30}>30 seconds (Deep)</option>
                    </select>
                  </div>
                </div>

                <div className="space-y-2">
                  <label htmlFor="battle-topic" className="text-xs font-semibold text-muted-foreground">
                    Battle Topic
                  </label>
                  <input
                    id="battle-topic"
                    type="text"
                    value={topic}
                    onChange={(e) => setTopic(e.target.value)}
                    placeholder="e.g. Thermodynamics, Calculus Derivatives, Organic Chemistry"
                    className="w-full rounded-xl border border-border bg-background px-3.5 py-2.5 text-sm text-foreground"
                  />
                  <div className="flex flex-wrap gap-1.5 pt-1">
                    {(QUICK_TOPICS[subject] || []).map((t) => (
                      <button
                        key={t}
                        type="button"
                        onClick={() => setTopic(t)}
                        className="px-2.5 py-1 rounded-lg bg-muted/60 hover:bg-muted border border-border text-xs font-medium text-foreground"
                      >
                        {t}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="space-y-1.5">
                  <label htmlFor="battle-notes" className="text-xs font-semibold text-muted-foreground">
                    Optional Shared Notes / Chapter Excerpt (for tailored questions)
                  </label>
                  <textarea
                    id="battle-notes"
                    rows={3}
                    value={notesText}
                    onChange={(e) => setNotesText(e.target.value)}
                    placeholder="Paste class notes if you want the 10 battle questions drawn directly from your material..."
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
                  className="w-full py-3.5 px-5 rounded-xl bg-primary text-primary-foreground font-semibold text-sm flex items-center justify-center gap-2 hover:bg-primary/90 disabled:opacity-50 transition-colors"
                >
                  {creatingRoom ? (
                    <>
                      <Loader2 size={18} className="animate-spin" />
                      <span>Generating 10 Sprint Questions &amp; Room Code...</span>
                    </>
                  ) : (
                    <>
                      <Plus size={18} />
                      <span>Create 4-Digit Battle Room</span>
                    </>
                  )}
                </button>
              </>
            ) : (
              <div className="space-y-6">
                <div className="space-y-1">
                  <h2 className="text-lg font-bold text-foreground">Join a Classmate’s Room</h2>
                  <p className="text-sm text-muted-foreground">
                    Enter the 4-digit room code shared by the host to enter the live 1v1 sprint lobby.
                  </p>
                </div>

                <div className="space-y-2">
                  <label htmlFor="join-code-input" className="text-xs font-semibold text-muted-foreground">
                    4-Digit Room Code
                  </label>
                  <input
                    id="join-code-input"
                    type="text"
                    inputMode="numeric"
                    maxLength={4}
                    value={joinCodeInput}
                    onChange={(e) => setJoinCodeInput(e.target.value.replace(/\D/g, '').slice(0, 4))}
                    placeholder="4829"
                    className="w-full text-center tracking-[0.6em] text-3xl font-extrabold font-mono tabular-nums rounded-xl border border-border bg-background py-4 text-foreground"
                  />
                </div>

                {errorMsg && (
                  <div className="p-3.5 rounded-xl bg-rose-500/10 border border-rose-500/20 text-rose-700 dark:text-rose-300 text-xs font-medium">
                    {errorMsg}
                  </div>
                )}

                <button
                  type="button"
                  onClick={() => handleJoinRoom()}
                  disabled={joiningRoom || joinCodeInput.length !== 4}
                  className="w-full py-3.5 px-5 rounded-xl bg-primary text-primary-foreground font-semibold text-sm flex items-center justify-center gap-2 hover:bg-primary/90 disabled:opacity-50 transition-colors"
                >
                  {joiningRoom ? (
                    <>
                      <Loader2 size={18} className="animate-spin" />
                      <span>Connecting to Room...</span>
                    </>
                  ) : (
                    <>
                      <LogIn size={18} />
                      <span>Join Battle Room</span>
                    </>
                  )}
                </button>
              </div>
            )}
          </section>

          {/* Right Column: Recent Battles / How It Works */}
          <aside className="lg:col-span-5 space-y-6">
            <div className="bg-card border border-border rounded-2xl p-6 space-y-4">
              <div className="flex items-center justify-between">
                <h3 className="text-base font-bold text-foreground">Your Battle Rooms</h3>
                <button
                  type="button"
                  onClick={loadRecentRooms}
                  disabled={loadingRecent}
                  className="text-xs font-semibold text-primary hover:underline"
                >
                  Refresh
                </button>
              </div>

              {loadingRecent ? (
                <div className="py-6 text-center text-xs text-muted-foreground">Loading rooms...</div>
              ) : recentRooms.length === 0 ? (
                <p className="text-xs text-muted-foreground">
                  No recent battles yet. Create a room and share the 4-digit code with a classmate to begin.
                </p>
              ) : (
                <div className="divide-y divide-border">
                  {recentRooms.map((r) => (
                    <div key={r.roomCode} className="py-3 first:pt-0 last:pb-0 flex items-center justify-between gap-3">
                      <div className="min-w-0">
                        <p className="text-sm font-bold text-foreground truncate">
                          Room #{r.roomCode} · {r.subject}
                        </p>
                        <p className="text-xs text-muted-foreground truncate">
                          {r.topic} · {r.status}
                        </p>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => handleJoinRoom(r.roomCode)}
                          className="px-3 py-1.5 rounded-lg bg-muted hover:bg-muted/80 text-xs font-semibold text-foreground"
                        >
                          Open
                        </button>
                        {user && r.hostId === user.uid && (
                          <button
                            type="button"
                            onClick={() => handleDeleteRoom(r.roomCode)}
                            title="Delete Room"
                            className="p-1.5 rounded-lg text-rose-600 dark:text-rose-400 hover:bg-rose-500/10"
                          >
                            <Trash2 size={14} />
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="bg-card border border-border rounded-2xl p-6 space-y-3">
              <h3 className="text-sm font-bold text-foreground">How 1v1 Quiz Battles Work</h3>
              <ol className="text-xs text-muted-foreground space-y-2 list-decimal list-inside leading-relaxed">
                <li>Host generates 10 MCQs and receives a unique 4-digit room code.</li>
                <li>Classmate enters the 4-digit code to connect live via real-time sync.</li>
                <li>Both sprint through the exact same 10 questions while watching each other’s live score.</li>
                <li>After finishing, both review all 10 questions and explanations side-by-side.</li>
              </ol>
            </div>
          </aside>
        </div>
      </div>
    );
  }

  return (
    <div className="max-w-6xl mx-auto space-y-6">
      {/* Live Room Top Bar */}
      <div className="bg-card border border-border rounded-2xl p-5 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-4">
          <div className="px-4 py-2 rounded-xl bg-primary/10 border border-primary/20 text-center">
            <p className="text-[11px] font-semibold text-muted-foreground">Room Code</p>
            <p className="text-2xl font-extrabold font-mono tracking-widest text-primary tabular-nums">
              {room.roomCode}
            </p>
          </div>
          <div className="space-y-0.5">
            <p className="text-xs font-semibold text-muted-foreground">
              {room.subject} · {room.status === 'waiting' ? 'Waiting Lobby' : room.status === 'active' ? 'Live Sprint' : 'Joint Review'}
            </p>
            <h1 className="text-lg font-bold text-foreground">{room.topic}</h1>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => copyRoomCode(room.roomCode)}
            className="px-3 py-2 rounded-xl border border-border bg-muted/40 hover:bg-muted text-xs font-semibold text-foreground flex items-center gap-1.5"
          >
            <Copy size={14} />
            <span>Copy Code</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setActiveRoomCode(null);
              setRoom(null);
            }}
            className="px-3 py-2 rounded-xl border border-border text-xs font-semibold text-muted-foreground hover:text-foreground"
          >
            Leave Lobby
          </button>
        </div>
      </div>

      {/* Waiting Lobby */}
      {room.status === 'waiting' && (
        <div className="bg-card border border-border rounded-2xl p-8 space-y-8">
          <div className="text-center space-y-2 max-w-lg mx-auto">
            <Users size={30} className="text-primary mx-auto" />
            <h2 className="text-2xl font-bold text-foreground">
              {room.guestId ? 'Both Players Connected!' : 'Waiting for Classmate to Join...'}
            </h2>
            <p className="text-sm text-muted-foreground">
              {room.guestId
                ? isHost
                  ? 'Click Start 10-Question Sprint whenever you are both ready.'
                  : 'Connected! Waiting for the host to start the 10-question sprint.'
                : `Share code ${room.roomCode} with your classmate so they can join from their Learnova account.`}
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-6 max-w-2xl mx-auto">
            <div className="p-5 rounded-xl border border-border bg-muted/30 space-y-1">
              <p className="text-xs font-semibold text-muted-foreground">Player 1 (Host)</p>
              <p className="text-lg font-bold text-foreground">{room.hostName}</p>
              <p className="text-xs font-semibold text-emerald-700 dark:text-emerald-300">Ready</p>
            </div>

            <div className="p-5 rounded-xl border border-border bg-muted/30 space-y-1">
              <p className="text-xs font-semibold text-muted-foreground">Player 2 (Challenger)</p>
              <p className="text-lg font-bold text-foreground">
                {room.guestId ? room.guestName : 'Waiting for opponent...'}
              </p>
              <p
                className={`text-xs font-semibold ${
                  room.guestId ? 'text-emerald-700 dark:text-emerald-300' : 'text-amber-700 dark:text-amber-300'
                }`}
              >
                {room.guestId ? 'Connected' : `Code: ${room.roomCode}`}
              </p>
            </div>
          </div>

          {errorMsg && (
            <div className="p-3.5 rounded-xl bg-rose-500/10 border border-rose-500/20 text-rose-700 dark:text-rose-300 text-xs font-medium max-w-2xl mx-auto">
              {errorMsg}
            </div>
          )}

          {isHost && (
            <div className="flex justify-center">
              <button
                type="button"
                onClick={handleStartMatch}
                disabled={!room.guestId || startingMatch}
                className="px-8 py-3.5 rounded-xl bg-primary text-primary-foreground font-semibold text-sm flex items-center gap-2 hover:bg-primary/90 disabled:opacity-50 transition-colors"
              >
                {startingMatch ? <Loader2 size={18} className="animate-spin" /> : <Play size={18} />}
                <span>Start 10-Question Sprint</span>
              </button>
            </div>
          )}
        </div>
      )}

      {/* Live 10-Question Sprint */}
      {room.status === 'active' && (
        <div className="space-y-6">
          {/* Real-Time Dual Scoreboard */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="bg-card border border-border rounded-2xl p-5 space-y-2.5">
              <div className="flex items-center justify-between text-sm">
                <span className="font-bold text-foreground">You ({playerName})</span>
                <span className="font-extrabold text-primary tabular-nums">
                  {myScore} pts · {myAnsweredCount}/{totalQuestions}
                </span>
              </div>
              <div className="h-2.5 rounded-full bg-muted overflow-hidden">
                <div
                  className="h-full bg-primary transition-all"
                  style={{ width: `${Math.round((myAnsweredCount / totalQuestions) * 100)}%` }}
                />
              </div>
            </div>

            <div className="bg-card border border-border rounded-2xl p-5 space-y-2.5">
              <div className="flex items-center justify-between text-sm">
                <span className="font-bold text-foreground">{oppName || 'Opponent'} (Live)</span>
                <span className="font-extrabold text-sky-600 dark:text-sky-400 tabular-nums">
                  {oppScore} pts · {oppAnsweredCount}/{totalQuestions}
                </span>
              </div>
              <div className="h-2.5 rounded-full bg-muted overflow-hidden">
                <div
                  className="h-full bg-sky-500 transition-all"
                  style={{ width: `${Math.round((oppAnsweredCount / totalQuestions) * 100)}%` }}
                />
              </div>
            </div>
          </div>

          {!isSprintDoneForMe && activeQuestion ? (
            <div dir={isRtl ? 'rtl' : 'ltr'} className="bg-card border border-border rounded-2xl p-6 md:p-8 space-y-6">
              <div className="flex items-center justify-between gap-3 border-b border-border pb-4" dir="ltr">
                <span className="text-xs font-bold text-muted-foreground tabular-nums">
                  Question {myAnsweredCount + 1} of {totalQuestions}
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
                {activeQuestion.question}
              </h2>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                {activeQuestion.options.map((opt, idx) => {
                  const isPicked = selectedChoice === idx;
                  return (
                    <button
                      key={idx}
                      type="button"
                      disabled={submittingAnswer}
                      onClick={() => commitAnswer(idx)}
                      className={`text-left p-4 rounded-xl border transition-all flex items-start gap-3 ${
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
            <div className="bg-card border border-border rounded-2xl p-10 text-center space-y-4">
              <Swords size={32} className="text-primary mx-auto" />
              <div className="space-y-1 max-w-md mx-auto">
                <h2 className="text-xl font-bold text-foreground">
                  Sprint Complete! Your Score: {myScore} / {totalQuestions}
                </h2>
                <p className="text-sm text-muted-foreground tabular-nums">
                  Waiting for {oppName || 'opponent'} ({oppAnsweredCount}/{totalQuestions} answered)...
                </p>
              </div>
              <button
                type="button"
                onClick={handleFinalizeReview}
                className="px-5 py-2.5 rounded-xl bg-primary text-primary-foreground font-semibold text-xs hover:bg-primary/90"
              >
                Finish Match &amp; Open Joint Review
              </button>
            </div>
          )}
        </div>
      )}

      {/* Finished: Winner Summary & Joint Post-Battle Explanation Review */}
      {room.status === 'finished' && (
        <div className="space-y-6">
          <div className="bg-card border border-border rounded-2xl p-6 md:p-8 space-y-6">
            <div className="flex flex-wrap items-center justify-between gap-4 border-b border-border pb-6">
              <div className="flex items-center gap-3">
                <div className="w-12 h-12 rounded-2xl bg-amber-500/10 text-amber-600 dark:text-amber-400 flex items-center justify-center">
                  <Trophy size={26} />
                </div>
                <div>
                  <p className="text-xs font-semibold text-muted-foreground">Final Battle Result</p>
                  <h2 className="text-2xl font-bold text-foreground">{winnerLabel}</h2>
                </div>
              </div>

              <button
                type="button"
                onClick={() => {
                  setActiveRoomCode(null);
                  setRoom(null);
                  void loadRecentRooms();
                }}
                className="px-4 py-2.5 rounded-xl bg-primary text-primary-foreground text-xs font-semibold flex items-center gap-1.5 hover:bg-primary/90"
              >
                <RotateCcw size={14} />
                <span>Play New Battle</span>
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="p-5 rounded-xl bg-muted/30 border border-border flex items-center justify-between">
                <div>
                  <p className="text-xs font-semibold text-muted-foreground flex items-center gap-1">
                    {room.hostScore >= room.guestScore && <Crown size={13} className="text-amber-500" />}
                    <span>Host · {room.hostName}</span>
                  </p>
                  <p className="text-xs text-muted-foreground mt-1 tabular-nums">
                    Sprint time: {formatDurationMs(room.hostFinishedAtMs)}
                  </p>
                </div>
                <span className="text-3xl font-extrabold text-primary tabular-nums">
                  {room.hostScore}/{totalQuestions}
                </span>
              </div>

              <div className="p-5 rounded-xl bg-muted/30 border border-border flex items-center justify-between">
                <div>
                  <p className="text-xs font-semibold text-muted-foreground flex items-center gap-1">
                    {room.guestScore >= room.hostScore && <Crown size={13} className="text-amber-500" />}
                    <span>Challenger · {room.guestName || 'Player 2'}</span>
                  </p>
                  <p className="text-xs text-muted-foreground mt-1 tabular-nums">
                    Sprint time: {formatDurationMs(room.guestFinishedAtMs)}
                  </p>
                </div>
                <span className="text-3xl font-extrabold text-sky-600 dark:text-sky-400 tabular-nums">
                  {room.guestScore}/{totalQuestions}
                </span>
              </div>
            </div>
          </div>

          {/* Joint 10-Question Answer & Explanation Review */}
          <div dir={isRtl ? 'rtl' : 'ltr'} className="bg-card border border-border rounded-2xl p-6 md:p-8 space-y-6">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h3 className="text-lg font-bold text-foreground">
                Joint Post-Battle Explanation Review ({totalQuestions} Questions)
              </h3>
              <button
                type="button"
                dir="ltr"
                disabled={savingBattleVault || battleVaultSaved}
                onClick={async () => {
                  const myArr = isHost ? room.hostAnswers : room.guestAnswers;
                  const missed = room.questions
                    .map((q, idx) => ({ q, chosen: myArr?.[idx] ?? -1 }))
                    .filter((item) => item.chosen !== item.q.correctIndex)
                    .map((item) => ({
                      subject: room.subject,
                      source: 'battle' as const,
                      question: item.q.question,
                      studentAnswer: item.chosen >= 0 ? item.q.options[item.chosen] || '' : 'Timed Out',
                      correctAnswer: item.q.options[item.q.correctIndex] || 'Correct option',
                      explanation: item.q.explanation,
                    }));
                  if (missed.length === 0) {
                    showToast({ variant: 'success', title: '100% Accuracy', message: 'You had zero mistakes in this sprint!' });
                    setBattleVaultSaved(true);
                    return;
                  }
                  setSavingBattleVault(true);
                  try {
                    const saved = await learningDataService.batchSaveMistakesToVault(missed);
                    setBattleVaultSaved(true);
                    showToast({
                      variant: 'success',
                      title: 'Saved to Mistake Vault',
                      message:
                        saved.length > 0
                          ? `Added ${saved.length} battle mistake${saved.length > 1 ? 's' : ''} for spaced review.`
                          : 'Missed questions are already saved in your Mistake Vault.',
                    });
                  } catch (err: any) {
                    showToast({
                      variant: 'error',
                      title: 'Save Failed',
                      message: err?.message || 'Could not save battle mistakes.',
                    });
                  } finally {
                    setSavingBattleVault(false);
                  }
                }}
                className="px-3.5 py-2 rounded-xl bg-primary text-primary-foreground text-xs font-semibold flex items-center gap-1.5 hover:bg-primary/90 disabled:opacity-60"
              >
                <BookmarkPlus size={14} />
                <span>
                  {savingBattleVault
                    ? 'Saving...'
                    : battleVaultSaved
                    ? 'Saved to Mistake Vault'
                    : 'Save Missed to Mistake Vault'}
                </span>
              </button>
            </div>

            <div className="divide-y divide-border">
              {room.questions.map((q, idx) => {
                const hChoice = room.hostAnswers?.[idx] ?? -1;
                const gChoice = room.guestAnswers?.[idx] ?? -1;
                const hRight = hChoice === q.correctIndex;
                const gRight = gChoice === q.correctIndex;

                return (
                  <div key={idx} className="py-5 first:pt-0 last:pb-0 space-y-3">
                    <div className="flex items-start justify-between gap-3">
                      <p className="text-sm font-bold text-foreground">
                        Q{idx + 1}. {q.question}
                      </p>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
                      <div
                        className={`p-3 rounded-xl border flex items-center gap-2 ${
                          hRight
                            ? 'border-emerald-500/30 bg-emerald-500/5 text-emerald-700 dark:text-emerald-300'
                            : 'border-rose-500/30 bg-rose-500/5 text-rose-700 dark:text-rose-300'
                        }`}
                      >
                        {hRight ? <CheckCircle2 size={15} /> : <XCircle size={15} />}
                        <span className="truncate">
                          <strong>{room.hostName}:</strong>{' '}
                          {hChoice >= 0 ? q.options[hChoice] || 'Answered' : 'Timed Out'}
                        </span>
                      </div>

                      <div
                        className={`p-3 rounded-xl border flex items-center gap-2 ${
                          gRight
                            ? 'border-emerald-500/30 bg-emerald-500/5 text-emerald-700 dark:text-emerald-300'
                            : 'border-rose-500/30 bg-rose-500/5 text-rose-700 dark:text-rose-300'
                        }`}
                      >
                        {gRight ? <CheckCircle2 size={15} /> : <XCircle size={15} />}
                        <span className="truncate">
                          <strong>{room.guestName || 'Challenger'}:</strong>{' '}
                          {gChoice >= 0 ? q.options[gChoice] || 'Answered' : 'Timed Out'}
                        </span>
                      </div>
                    </div>

                    <div className="p-3.5 rounded-xl bg-muted/40 border border-border text-xs space-y-1">
                      <p className="font-bold text-foreground">
                        Correct Answer: {q.options[q.correctIndex]}
                      </p>
                      <p className="text-muted-foreground leading-relaxed">{q.explanation}</p>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
