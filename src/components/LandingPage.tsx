import React from 'react';
import { motion } from 'motion/react';
import { useNavigate } from 'react-router-dom';
import {
  ArrowRight,
  Atom,
  Beaker,
  Binary,
  BookOpen,
  Calculator,
  ChevronRight,
  Cpu,
  Dna,
  Download,
  FileCheck2,
  FlaskConical,
  Mic,
  Presentation,
  Swords,
  Trophy,
} from 'lucide-react';
import Header from './Header';
import { useAuth } from '../hooks/useAuth';
import SEO from './SEO';
import Footer from './Footer';
import { BrandWordmark, Logo } from './Logo';

const heroContainerVariants = {
  hidden: { opacity: 0 },
  visible: {
    opacity: 1,
    transition: {
      staggerChildren: 0.08,
      delayChildren: 0.04,
    },
  },
};

const heroItemVariants = {
  hidden: { opacity: 0, y: 16 },
  visible: {
    opacity: 1,
    y: 0,
    transition: { duration: 0.45, ease: [0.16, 1, 0.3, 1] as const },
  },
};

export default function LandingPage() {
  const { user, profile } = useAuth();
  const navigate = useNavigate();

  React.useEffect(() => {
    if (user && profile) {
      navigate('/dashboard');
    }
  }, [user, profile, navigate]);

  const handleGetStarted = () => {
    if (user) {
      if (profile) {
        navigate('/dashboard');
      } else {
        navigate('/registration');
      }
    } else {
      navigate('/login');
    }
  };

  const openSubjectOrLogin = (subjectId: string) => {
    if (user && profile) {
      navigate(`/subject/${subjectId}?tab=tool`);
    } else {
      navigate('/login');
    }
  };

  const openFeatureOrLogin = (route: string) => {
    if (user && profile) {
      navigate(route);
    } else {
      navigate('/login');
    }
  };

  const SITE_URL =
    (import.meta as any).env.VITE_SITE_URL ||
    (typeof window !== 'undefined' ? window.location.origin : 'https://learnova-labs.vercel.app');

  const homepageSchema = [
    {
      '@context': 'https://schema.org',
      '@type': 'Organization',
      '@id': `${SITE_URL}/#organization`,
      name: 'LearNova',
      url: SITE_URL,
      sameAs: [],
    },
    {
      '@context': 'https://schema.org',
      '@type': 'WebSite',
      '@id': `${SITE_URL}/#website`,
      url: SITE_URL,
      name: 'LearNova',
      description: 'Interactive Virtual Labs, Multi-Student Compete Arena & AI Learning Platform',
      publisher: {
        '@id': `${SITE_URL}/#organization`,
      },
    },
  ];

  const subjectShowcase = [
    { id: 'physics', label: 'Physics', desc: '3D Solar Orbits, Optics & Waves', icon: Atom, color: 'text-purple-500' },
    { id: 'chemistry', label: 'Chemistry', desc: '3D VSEPR Molecules & Titration', icon: Beaker, color: 'text-orange-500' },
    { id: 'biology', label: 'Biology', desc: '3D Cells, Organelle Builder & Lab', icon: Dna, color: 'text-emerald-500' },
    { id: 'computer', label: 'Computer Sci', desc: 'Python IDE & Packet Simulator', icon: Binary, color: 'text-blue-500' },
    { id: 'math', label: 'Mathematics', desc: 'Calculus Grapher & 3D Polyhedra', icon: Calculator, color: 'text-indigo-500' },
    { id: 'electrical', label: 'Electrical Eng.', desc: 'DC Circuits & Logic Gates', icon: Cpu, color: 'text-amber-500' },
  ];

  return (
    <div className="min-h-screen bg-background text-foreground relative overflow-x-hidden selection:bg-primary/25">
      <SEO
        title="LearNova | Interactive STEM Virtual Labs, Compete Arena & AI Study Workspace"
        description="Master Physics, Chemistry, Biology, Math & Computing with LearNova's interactive virtual labs, formula studio, photo paper grader, AI viva interviews, and multi-student competitions."
        canonicalPath="/"
        schema={homepageSchema}
      />
      <Header />

      {/* Balanced Editorial Hero Section with Subtle Architectural Grid & Ambient Glow */}
      <section className="relative pt-20 pb-16 sm:pt-28 sm:pb-24 px-6 border-b border-border/60 overflow-hidden">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 hero-grid-bg opacity-45 [mask-image:radial-gradient(ellipse_at_top,black_30%,transparent_78%)]"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -top-24 right-1/4 w-[420px] h-[420px] rounded-full bg-primary/12 blur-[110px] animate-ambient-drift"
        />

        <div className="max-w-7xl mx-auto grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-center relative z-10">
          {/* Left Hero Copy & Primary CTAs */}
          <motion.div
            variants={heroContainerVariants}
            initial="hidden"
            animate="visible"
            className="lg:col-span-7 space-y-6 text-center lg:text-left"
          >
            <motion.div variants={heroItemVariants} className="flex items-center justify-center lg:justify-start gap-2.5 text-xs font-medium text-muted-foreground">
              <Logo className="w-5 h-5 rounded-md shrink-0" />
              <span>Virtual STEM Labs</span>
              <span aria-hidden="true">·</span>
              <span>Multi-Student Compete</span>
              <span aria-hidden="true">·</span>
              <span>Urdu, Sindhi &amp; English</span>
            </motion.div>

            <motion.h1
              variants={heroItemVariants}
              className="text-4xl sm:text-5xl lg:text-6xl font-extrabold tracking-tight leading-[1.08] text-balance"
            >
              Master Science &amp; Exams with <BrandWordmark />
            </motion.h1>

            <motion.p
              variants={heroItemVariants}
              className="text-base sm:text-lg text-muted-foreground max-w-2xl mx-auto lg:mx-0 leading-relaxed"
            >
              Run interactive Physics, Chemistry, Biology, Math, and Electrical labs with built-in formula solvers, grade handwritten papers by photo, practice oral viva interviews, and compete live with classmates.
            </motion.p>

            <motion.div
              variants={heroItemVariants}
              className="flex flex-col sm:flex-row gap-3.5 justify-center lg:justify-start pt-2"
            >
              <button
                type="button"
                onClick={handleGetStarted}
                className="group inline-flex items-center justify-center gap-2 px-7 py-3.5 rounded-xl bg-primary text-primary-foreground font-bold text-sm shadow-lg shadow-primary/20 cursor-pointer btn-press cta-shimmer whitespace-nowrap shrink-0"
              >
                <span>{user ? 'Open Dashboard' : 'Get Started Free'}</span>
                <ArrowRight size={16} className="transition-transform duration-200 group-hover:translate-x-1" />
              </button>
              <button
                type="button"
                onClick={() => navigate('/about-us')}
                className="inline-flex items-center justify-center gap-2 px-7 py-3.5 rounded-xl border border-border bg-card font-semibold text-sm text-foreground hover:bg-muted cursor-pointer btn-press whitespace-nowrap shrink-0"
              >
                <BookOpen size={16} />
                <span>Explore Platform</span>
              </button>
              <a
                href="/LearNova_Presentation.pptx"
                download="LearNova_Presentation.pptx"
                className="inline-flex items-center justify-center gap-2 px-5 py-3.5 rounded-xl border border-amber-500/40 bg-amber-500/10 font-semibold text-sm text-amber-600 dark:text-amber-300 hover:bg-amber-500/20 cursor-pointer btn-press whitespace-nowrap shrink-0"
              >
                <Presentation size={16} />
                <span>Project PPT (34 Slides · Video Demos)</span>
                <Download size={14} />
              </a>
            </motion.div>
          </motion.div>

          {/* Right Interactive Workspace Preview Showcase */}
          <motion.div
            initial={{ opacity: 0, y: 24, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            transition={{ duration: 0.6, delay: 0.16, ease: [0.16, 1, 0.3, 1] }}
            className="lg:col-span-5"
          >
            <div className="bg-card border border-border rounded-3xl p-6 shadow-xl space-y-5 relative overflow-hidden">
              <div className="flex items-center justify-between border-b border-border pb-4">
                <div className="flex items-center gap-3">
                  <div className="animate-float-gentle">
                    <Logo className="w-10 h-10 shrink-0" />
                  </div>
                  <div>
                    <p className="text-sm font-bold text-foreground">
                      <BrandWordmark /> Studio
                    </p>
                    <p className="text-xs text-muted-foreground">All-in-one interactive STEM toolkit</p>
                  </div>
                </div>
                <span className="text-xs font-semibold text-primary whitespace-nowrap">
                  6 Subject Labs
                </span>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <PreviewTile
                  icon={<Atom size={17} className="text-purple-500" />}
                  title="Physics & Formula Lab"
                  detail="Optics, Orbits, Mechanics"
                  onClick={() => openSubjectOrLogin('physics')}
                />
                <PreviewTile
                  icon={<Beaker size={17} className="text-orange-500" />}
                  title="Chemistry Bench"
                  detail="3D Molecules & Titration"
                  onClick={() => openSubjectOrLogin('chemistry')}
                />
                <PreviewTile
                  icon={<Dna size={17} className="text-emerald-500" />}
                  title="Biolab Atlas"
                  detail="3D Cell & Microscope"
                  onClick={() => openSubjectOrLogin('biology')}
                />
                <PreviewTile
                  icon={<Calculator size={17} className="text-sky-500" />}
                  title="Math & Circuits"
                  detail="Grapher & Oscilloscope"
                  onClick={() => openSubjectOrLogin('math')}
                />
              </div>

              <div className="p-4 rounded-2xl bg-muted/40 border border-border flex items-center justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-9 h-9 rounded-xl bg-amber-500/15 text-amber-600 dark:text-amber-400 flex items-center justify-center shrink-0">
                    <Trophy size={18} />
                  </div>
                  <div className="min-w-0">
                    <p className="text-xs font-bold text-foreground truncate">
                      Multi-Student Compete Arena
                    </p>
                    <p className="text-[11px] text-muted-foreground truncate">
                      Compete live via MCQs, Exam, or Oral Interview
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => openFeatureOrLogin('/quiz-battle')}
                  className="px-3.5 py-2 rounded-xl bg-primary text-primary-foreground text-xs font-semibold shrink-0 cursor-pointer btn-press whitespace-nowrap"
                >
                  Enter
                </button>
              </div>
            </div>
          </motion.div>
        </div>
      </section>

      {/* Interactive 6-Subject STEM Labs Explorer Strip */}
      <section className="py-12 px-6 border-b border-border/60 bg-muted/15">
        <div className="max-w-7xl mx-auto">
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-2 mb-6">
            <div>
              <h2 className="text-xl font-bold tracking-tight text-foreground">Interactive Virtual Labs</h2>
              <p className="text-xs text-muted-foreground mt-0.5">Select any subject to open its 3D simulations and formula solver</p>
            </div>
            <button
              type="button"
              onClick={handleGetStarted}
              className="text-xs font-semibold text-primary hover:underline inline-flex items-center gap-1 self-start sm:self-auto cursor-pointer"
            >
              <span>Open Workspace</span>
              <ChevronRight size={14} />
            </button>
          </div>
          <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-3">
            {subjectShowcase.map((subj, idx) => {
              const Icon = subj.icon;
              return (
                <motion.button
                  key={subj.id}
                  type="button"
                  initial={{ opacity: 0, y: 12 }}
                  whileInView={{ opacity: 1, y: 0 }}
                  viewport={{ once: true, amount: 0.2 }}
                  transition={{ duration: 0.35, delay: idx * 0.04, ease: [0.16, 1, 0.3, 1] }}
                  whileHover={{ y: -3 }}
                  whileTap={{ scale: 0.98 }}
                  onClick={() => openSubjectOrLogin(subj.id)}
                  className="text-left p-4 rounded-2xl bg-card border border-border hover:border-primary/40 hover:shadow-md transition-colors group cursor-pointer space-y-2.5"
                >
                  <div className="w-9 h-9 rounded-xl bg-muted flex items-center justify-center group-hover:scale-110 group-hover:rotate-3 transition-transform duration-200">
                    <Icon size={18} className={subj.color} />
                  </div>
                  <div>
                    <p className="text-sm font-semibold text-foreground truncate">{subj.label}</p>
                    <p className="text-[11px] text-muted-foreground line-clamp-1 mt-0.5">{subj.desc}</p>
                  </div>
                </motion.button>
              );
            })}
          </div>
        </div>
      </section>

      {/* Core Modules Feature Grid */}
      <section className="py-16 sm:py-24 px-6 max-w-7xl mx-auto">
        <motion.div
          initial={{ opacity: 0, y: 14 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true, amount: 0.3 }}
          transition={{ duration: 0.4, ease: [0.16, 1, 0.3, 1] }}
          className="max-w-2xl mb-12 space-y-2"
        >
          <p className="text-xs font-bold tracking-wide text-primary">Core Capabilities</p>
          <h2 className="text-3xl sm:text-4xl font-bold tracking-tight text-foreground text-balance">
            Everything needed for conceptual clarity and board exams
          </h2>
          <p className="text-sm sm:text-base text-muted-foreground">
            Built for daily practice, visual experimentation, and collaborative classroom challenges.
          </p>
        </motion.div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          <FeatureCard
            index={0}
            icon={<FlaskConical className="w-6 h-6 text-primary" />}
            title="Virtual STEM Labs & Formula Studio"
            description="Experiment with 3D molecules, acid-base titrations, optical lenses, cell organelles, Python algorithms, and interactive offline unit-aware formula solvers inside every lab."
            actionLabel="Explore Labs"
            onClick={() => openSubjectOrLogin('physics')}
          />
          <FeatureCard
            index={1}
            icon={<FileCheck2 className="w-6 h-6 text-emerald-500" />}
            title="Handwritten Paper Grader & Mock Exams"
            description="Snap a photo of handwritten math or physics work for line-by-line examiner feedback, custom marks & board options, plus timed Section A/B/C mock exams."
            actionLabel="Try Paper Grader"
            onClick={() => openFeatureOrLogin('/handwritten-grader')}
          />
          <FeatureCard
            index={2}
            icon={<Swords className="w-6 h-6 text-sky-500" />}
            title="Multi-Student Compete Arena"
            description="Create a 4-digit room code so classmates can compete together in real time across MCQs, shared Board Exams, or AI-evaluated Oral Viva Interviews."
            actionLabel="Join Arena"
            onClick={() => openFeatureOrLogin('/quiz-battle')}
          />
          <FeatureCard
            index={3}
            icon={<Mic className="w-6 h-6 text-orange-500" />}
            title="Chatbot Lumi & Multilingual Voice"
            description="Practice oral viva examinations, listen to concept explanations in natural Sindhi, Urdu, and English, and organize your daily targets in your Dashboard Study Planner."
            actionLabel="Talk to Lumi"
            onClick={() => openFeatureOrLogin('/ai-chat')}
          />
        </div>
      </section>

      {/* Clean Call to Action Banner */}
      <section className="pb-20 px-6">
        <motion.div
          initial={{ opacity: 0, y: 16 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true, amount: 0.3 }}
          transition={{ duration: 0.45, ease: [0.16, 1, 0.3, 1] }}
          className="max-w-5xl mx-auto p-8 sm:p-14 rounded-3xl bg-card border border-border shadow-sm flex flex-col md:flex-row items-center justify-between gap-6"
        >
          <div className="space-y-2 text-center md:text-left">
            <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-foreground text-balance">
              Ready to step inside your study workspace?
            </h2>
            <p className="text-sm text-muted-foreground max-w-xl">
              Sign in to launch virtual labs, check your AI Learning Twin progress, and compete with classmates.
            </p>
          </div>
          <button
            type="button"
            onClick={handleGetStarted}
            className="px-7 py-3.5 rounded-xl bg-primary text-primary-foreground font-bold text-sm whitespace-nowrap shrink-0 cursor-pointer btn-press cta-shimmer"
          >
            {user ? 'Open Dashboard' : 'Start Learning Now'}
          </button>
        </motion.div>
      </section>

      <Footer />
    </div>
  );
}

function PreviewTile({
  icon,
  title,
  detail,
  onClick,
}: {
  icon: React.ReactNode;
  title: string;
  detail: string;
  onClick: () => void;
}) {
  return (
    <motion.button
      type="button"
      onClick={onClick}
      whileHover={{ y: -2, scale: 1.015 }}
      whileTap={{ scale: 0.98 }}
      transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
      className="text-left p-3.5 rounded-2xl bg-muted/40 border border-border/80 hover:border-primary/40 hover:bg-muted/60 transition-colors space-y-1.5 cursor-pointer group"
    >
      <div className="w-8 h-8 rounded-lg bg-card border border-border flex items-center justify-center group-hover:scale-110 transition-transform duration-200">
        {icon}
      </div>
      <p className="text-xs font-bold text-foreground leading-tight">{title}</p>
      <p className="text-[11px] text-muted-foreground leading-tight">{detail}</p>
    </motion.button>
  );
}

function FeatureCard({
  index,
  icon,
  title,
  description,
  actionLabel,
  onClick,
}: {
  index: number;
  icon: React.ReactNode;
  title: string;
  description: string;
  actionLabel: string;
  onClick: () => void;
}) {
  return (
    <motion.div
      initial={{ opacity: 0, y: 16 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, amount: 0.2 }}
      transition={{ duration: 0.4, delay: index * 0.06, ease: [0.16, 1, 0.3, 1] }}
      whileHover={{ y: -3 }}
      className="p-7 rounded-2xl border border-border bg-card hover:border-foreground/25 hover:shadow-md transition-colors space-y-4 flex flex-col justify-between group"
    >
      <div className="space-y-3">
        <div className="w-11 h-11 rounded-xl bg-muted flex items-center justify-center group-hover:scale-110 group-hover:rotate-3 transition-transform duration-200">
          {icon}
        </div>
        <h3 className="text-lg font-bold tracking-tight text-foreground">{title}</h3>
        <p className="text-sm text-muted-foreground leading-relaxed">{description}</p>
      </div>
      <button
        type="button"
        onClick={onClick}
        className="inline-flex items-center gap-1.5 text-xs font-semibold text-primary hover:underline self-start cursor-pointer pt-1"
      >
        <span>{actionLabel}</span>
        <ChevronRight size={14} className="transition-transform group-hover:translate-x-0.5" />
      </button>
    </motion.div>
  );
}
