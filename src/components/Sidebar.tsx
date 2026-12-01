import React from 'react';
import { NavLink } from 'react-router-dom';
import { motion } from 'motion/react';
import { 
  LayoutDashboard, 
  MessageSquare, 
  AudioLines, 
  Image as ImageIcon, 
  Binary, 
  Atom, 
  Dna, 
  Beaker,
  FileQuestion,
  Calculator,
  Cpu,
  BrainCircuit,
  CalendarDays,
  FileCheck2,
  Mic,
  Swords,
  BookMarked,
  FileSpreadsheet,
  Sigma,
  Network,
  Headphones
} from 'lucide-react';
import { Logo } from './Logo';
import { useAuth } from '../hooks/useAuth';
import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';

function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export default function Sidebar() {
  const { profile } = useAuth();

  const navItems = [
    { to: '/dashboard', icon: LayoutDashboard, label: 'Dashboard' },
    { to: '/study-planner', icon: CalendarDays, label: 'Study Planner' },
    { to: '/learn-hub', icon: BrainCircuit, label: 'LearnLab Hub' },
    { to: '/ai-chat', icon: MessageSquare, label: 'AI Chatbot' },
    { to: '/mcqs', icon: FileQuestion, label: 'MCQs Provider' },
    { to: '/explainer', icon: ImageIcon, label: 'AI Explainer' },
    { to: '/handwritten-grader', icon: FileCheck2, label: 'Paper Grader' },
    { to: '/viva-examiner', icon: Mic, label: 'AI Viva Voice' },
    { to: '/quiz-battle', icon: Swords, label: '1v1 Quiz Battle' },
    { to: '/mistake-vault', icon: BookMarked, label: 'Mistake Vault' },
    { to: '/mock-exam', icon: FileSpreadsheet, label: 'Board Mock Exam' },
    { to: '/formula-studio', icon: Sigma, label: 'Formula Studio' },
    { to: '/mind-map', icon: Network, label: 'Mind-Map Visuals' },
    { to: '/audio-revision', icon: Headphones, label: 'Audio Podcast' },
    { to: '/sindhi-voice-explainer', icon: AudioLines, label: 'Sindhi Voice' },
  ];

  const subjectItems = [
    { id: 'computer', icon: Binary, label: 'Computer' },
    { id: 'physics', icon: Atom, label: 'Physics' },
    { id: 'biology', icon: Dna, label: 'Biology' },
    { id: 'chemistry', icon: Beaker, label: 'Chemistry' },
    { id: 'math', icon: Calculator, label: 'Mathematics' },
    { id: 'electrical', icon: Cpu, label: 'Electrical Eng.' },
  ];

  return (
    <aside className="w-64 border-r border-border flex flex-col hidden lg:flex bg-card h-screen sticky top-0 overflow-hidden">
      <div className="p-8 flex-1 scrollbar-hide overflow-y-auto">
        <div className="flex items-center gap-3 font-black text-2xl mb-10">
           <Logo className="w-10 h-10 shrink-0 shadow-lg shadow-primary/20 text-primary" />
           <span className="tracking-tight">
             <span className="text-foreground">Lear</span>
             <span className="text-primary">Nova</span>
           </span>
        </div>

        <nav className="space-y-1.5">
          <p className="text-[11px] font-semibold text-muted-foreground mb-3 px-3">Main Menu</p>
          {navItems.map(item => (
            <NavLink
              key={item.to}
              to={item.to}
              className={({ isActive }) => cn(
                "relative flex items-center gap-3 px-4 py-2.5 rounded-2xl text-sm font-semibold transition-colors group",
                isActive 
                  ? "text-primary-foreground" 
                  : "text-muted-foreground hover:bg-muted hover:text-foreground"
              )}
            >
              {({ isActive }) => (
                <>
                  {isActive && (
                    <motion.span
                      layoutId="sidebar-active-pill"
                      transition={{ type: 'spring', stiffness: 420, damping: 32 }}
                      className="absolute inset-0 rounded-2xl bg-primary shadow-md shadow-primary/20"
                    />
                  )}
                  <item.icon size={18} className="relative z-10 transition-transform duration-150 group-hover:translate-x-0.5 shrink-0" />
                  <span className="relative z-10 truncate">{item.label}</span>
                </>
              )}
            </NavLink>
          ))}

          <p className="text-[11px] font-semibold text-muted-foreground mt-8 mb-3 px-3">Academic Subjects</p>
          {subjectItems.map(item => (
            <NavLink
              key={item.id}
              to={`/subject/${item.id}`}
              className={({ isActive }) => cn(
                "relative flex items-center gap-3 px-4 py-2.5 rounded-2xl text-sm font-semibold transition-colors group",
                isActive 
                  ? "text-primary-foreground" 
                  : "text-muted-foreground hover:bg-muted hover:text-foreground"
              )}
            >
              {({ isActive }) => (
                <>
                  {isActive && (
                    <motion.span
                      layoutId="sidebar-active-pill"
                      transition={{ type: 'spring', stiffness: 420, damping: 32 }}
                      className="absolute inset-0 rounded-2xl bg-primary shadow-md shadow-primary/20"
                    />
                  )}
                  <item.icon size={18} className="relative z-10 transition-transform duration-150 group-hover:translate-x-0.5 shrink-0" />
                  <span className="relative z-10 truncate">{item.label}</span>
                </>
              )}
            </NavLink>
          ))}
        </nav>
      </div>

      <div className="p-6 border-t border-border bg-muted/20">
        {profile && (
          <div className="flex flex-col gap-2">
            <div className="flex items-center gap-4 bg-card p-3 rounded-2xl border border-border shadow-sm">
              <div className="w-10 h-10 rounded-xl bg-primary text-primary-foreground flex items-center justify-center font-bold text-lg shadow-inner shrink-0">
                {profile.displayName?.[0] || 'U'}
              </div>
              <div className="min-w-0 flex-1">
                <p className="text-sm font-bold truncate leading-none mb-1">{profile.displayName}</p>
                <p className="text-[11px] font-medium text-muted-foreground capitalize">{profile.role}</p>
              </div>
            </div>
            <div className="mt-2 text-center">
              <span className="text-[11px] font-semibold text-muted-foreground/60 font-sans">
                Created by <span className="text-primary font-bold">Safiullah</span>
              </span>
            </div>
          </div>
        )}
      </div>
    </aside>
  );
}
