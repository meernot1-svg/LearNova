export type UserRole = 'Mentor' | 'Student';
export type Subject = 'computer' | 'physics' | 'biology' | 'chemistry' | 'math' | 'electrical';
export type MaterialType = 'video' | 'book' | 'pdf';

export interface UserProfile {
  uid: string;
  email: string;
  displayName: string;
  username: string;
  fullName: string;
  fatherName?: string;
  phone?: string;
  address?: string;
  role: UserRole;
  achievements: string[];
  createdAt: any;
  level?: number;
  points?: number;
}

export interface Material {
  id: string;
  title: string;
  description: string;
  subject: Subject;
  type: MaterialType;
  url: string;
  mentorId: string;
  createdAt: any;
  isPrioritized?: boolean;
}

export interface Course {
  id: string;
  title: string;
  description: string;
  subject: Subject;
  mentorId: string;
  materialIds: string[];
  createdAt: any;
  isPrioritized?: boolean;
}

export interface Progress {
  id: string;
  userId: string;
  materialId: string;
  status: 'completed';
  updatedAt: any;
}

export interface StudyReminder {
  id: string;
  userId: string;
  subject: Subject | string;
  topic: string;
  time: any;
  isNotified: boolean;
  createdAt: any;
}

export type LabSubject = 'chemistry' | 'physics' | 'biology' | 'computer' | 'math' | 'electrical';

export interface QuizQuestionItem {
  question: string;
  options: string[];
  correctIndex: number;
  selectedIndex?: number;
  explanation?: string;
}

export interface SavedQuiz {
  id: string;
  userId: string;
  title: string;
  subject: string;
  questions: QuizQuestionItem[];
  score: number;
  totalQuestions: number;
  timeSpentSeconds: number;
  isExamMode: boolean;
  notes: string;
  createdAt: any;
  updatedAt: any;
}

export interface CreateSavedQuizInput {
  title: string;
  subject?: string;
  questions: QuizQuestionItem[];
  score: number;
  totalQuestions?: number;
  timeSpentSeconds?: number;
  isExamMode?: boolean;
  notes?: string;
}

export interface UpdateSavedQuizInput {
  title?: string;
  subject?: string;
  notes?: string;
  score?: number;
  timeSpentSeconds?: number;
  questions?: QuizQuestionItem[];
}

export interface LabResult {
  id: string;
  userId: string;
  experimentTitle: string;
  subject: LabSubject;
  outcome: string;
  formula: string;
  measurements: string;
  notes: string;
  createdAt: any;
  updatedAt: any;
}

export interface CreateLabResultInput {
  experimentTitle: string;
  subject: LabSubject;
  outcome: string;
  formula?: string;
  measurements?: string;
  notes?: string;
}

export interface UpdateLabResultInput {
  experimentTitle?: string;
  subject?: LabSubject;
  outcome?: string;
  formula?: string;
  measurements?: string;
  notes?: string;
}

export type PlannerSubject = LabSubject | 'general';
export type StudyPriority = 'high' | 'medium' | 'low';

export interface ExamSchedule {
  id: string;
  userId: string;
  subject: PlannerSubject;
  title: string;
  examDate: any;
  notes: string;
  completed: boolean;
  createdAt: any;
  updatedAt: any;
}

export interface CreateExamScheduleInput {
  subject: PlannerSubject;
  title: string;
  examDate: Date;
  notes?: string;
}

export interface UpdateExamScheduleInput {
  subject?: PlannerSubject;
  title?: string;
  examDate?: Date;
  notes?: string;
  completed?: boolean;
}

export interface StudyChecklistItem {
  id: string;
  userId: string;
  planDate: string; // YYYY-MM-DD
  title: string;
  subject: PlannerSubject;
  durationMinutes: number;
  priority: StudyPriority;
  focusReason: string;
  actionRoute: string;
  completed: boolean;
  isAiSuggested: boolean;
  createdAt: any;
  updatedAt: any;
}

export interface CreateStudyChecklistInput {
  planDate: string;
  title: string;
  subject: PlannerSubject;
  durationMinutes?: number;
  priority?: StudyPriority;
  focusReason?: string;
  actionRoute?: string;
  isAiSuggested?: boolean;
}

export interface UpdateStudyChecklistInput {
  planDate?: string;
  title?: string;
  subject?: PlannerSubject;
  durationMinutes?: number;
  priority?: StudyPriority;
  focusReason?: string;
  actionRoute?: string;
  completed?: boolean;
}

export type MistakeSource = 'mcq' | 'battle' | 'grader' | 'manual';

export interface MistakeVaultItem {
  id: string;
  userId: string;
  subject: string;
  source: MistakeSource;
  question: string;
  studentAnswer: string;
  correctAnswer: string;
  explanation: string;
  intervalDays: number;
  repetitions: number;
  mastered: boolean;
  nextReviewAt: any;
  createdAt: any;
  updatedAt: any;
}

export interface CreateMistakeVaultInput {
  subject: string;
  source: MistakeSource;
  question: string;
  studentAnswer?: string;
  correctAnswer: string;
  explanation?: string;
}

export interface UpdateMistakeVaultInput {
  intervalDays?: number;
  repetitions?: number;
  mastered?: boolean;
  nextReviewAt?: Date;
  explanation?: string;
}


