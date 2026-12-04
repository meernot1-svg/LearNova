import React from 'react';
import { motion } from 'motion/react';
import { useNavigate } from 'react-router-dom';
import {
  ArrowRight,
  Atom,
  Beaker,
  BookOpen,
  Calculator,
  Dna,
  Download,
  FileCheck2,
  FileText,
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

  return (
    <div className="min-h-screen bg-background text-foreground relative overflow-x-hidden selection:bg-primary/25">
      <SEO
        title="LearNova | Interactive STEM Virtual Labs, Compete Arena & AI Study Workspace"
        description="Master Physics, Chemistry, Biology, Math & Computing with LearNova's interactive virtual labs, formula studio, photo paper grader, AI viva interviews, and multi-student competitions."
        canonicalPath="/"
        schema={homepageSchema}
      />
      <Header />

      {/* Balanced Editorial Hero Section */}
      <section className="relative pt-24 pb-16 sm:pt-32 sm:pb-24 px-6 border-b border-border/60">
        <div className="max-w-7xl mx-auto grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-center">
          {/* Left Hero Copy & Primary CTAs */}
          <motion.div
            initial={{ opacity: 0, y: 18 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.5, ease: [0.16, 1, 0.3, 1] }}
            className="lg:col-span-7 space-y-6 text-center lg:text-left"
          >
            <div className="inline-flex items-center gap-2.5 px-3.5 py-1.5 rounded-xl bg-muted border border-border text-xs font-semibold text-muted-foreground">
              <Logo className="w-5 h-5 rounded-md" />
              <span>Virtual STEM Labs · Multi-Student Compete · Urdu, Sindhi &amp; English</span>
            </div>

            <h1 className="text-4xl sm:text-5xl lg:text-6xl font-extrabold tracking-tight leading-[1.08] text-balance">
              Master Science &amp; Exams with <BrandWordmark />
            </h1>

            <p className="text-base sm:text-lg text-muted-foreground max-w-2xl mx-auto lg:mx-0 leading-relaxed">
              Run interactive Physics, Chemistry, Biology, Math, and Electrical labs with built-in formula solvers, grade handwritten papers by photo, practice oral viva interviews, and compete live with classmates.
            </p>

            <div className="flex flex-col sm:flex-row gap-3.5 justify-center lg:justify-start pt-2">
              <button
                type="button"
                onClick={handleGetStarted}
                className="inline-flex items-center justify-center gap-2 px-7 py-3.5 rounded-xl bg-primary text-primary-foreground font-bold text-sm hover:opacity-90 transition-opacity shadow-lg shadow-primary/20 cursor-pointer"
              >
                <span>{user ? 'Open Dashboard' : 'Get Started Free'}</span>
                <ArrowRight size={16} />
              </button>
              <button
                type="button"
                onClick={() => navigate('/about-us')}
                className="inline-flex items-center justify-center gap-2 px-7 py-3.5 rounded-xl border border-border bg-card font-semibold text-sm text-foreground hover:bg-muted transition-colors cursor-pointer"
              >
                <BookOpen size={16} />
                <span>Explore Platform</span>
              </button>
              <a
                href="/LearNova_Presentation.pptx"
                download="LearNova_Presentation.pptx"
                className="inline-flex items-center justify-center gap-2 px-5 py-3.5 rounded-xl border border-amber-500/40 bg-amber-500/10 font-semibold text-sm text-amber-600 dark:text-amber-300 hover:bg-amber-500/20 transition-colors cursor-pointer"
              >
                <Presentation size={16} />
                <span>Project PPT (26 Slides)</span>
                <Download size={14} />
              </a>
              <a
                href="/LearNova_Exhibition_Guide.docx"
                download="LearNova_Exhibition_Guide.docx"
                className="inline-flex items-center justify-center gap-2 px-5 py-3.5 rounded-xl border border-sky-500/40 bg-sky-500/10 font-semibold text-sm text-sky-600 dark:text-sky-300 hover:bg-sky-500/20 transition-colors cursor-pointer"
              >
                <FileText size={16} />
                <span>Exhibition Guide (.DOCX)</span>
                <Download size={14} />
              </a>
            </div>
          </motion.div>

          {/* Right Interactive Workspace Preview Showcase */}
          <motion.div
            initial={{ opacity: 0, y: 22 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.6, delay: 0.12, ease: [0.16, 1, 0.3, 1] }}
            className="lg:col-span-5"
          >
            <div className="bg-card border border-border rounded-3xl p-6 shadow-xl space-y-5 relative overflow-hidden">
              <div className="flex items-center justify-between border-b border-border pb-4">
                <div className="flex items-center gap-3">
                  <Logo className="w-10 h-10 shrink-0" />
                  <div>
                    <p className="text-sm font-bold text-foreground">
                      <BrandWordmark /> Studio
                    </p>
                    <p className="text-xs text-muted-foreground">All-in-one interactive STEM toolkit</p>
                  </div>
                </div>
                <span className="text-[11px] font-bold px-2.5 py-1 rounded-lg bg-primary/10 text-primary">
                  Live Labs
                </span>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <PreviewTile
                  icon={<Atom size={17} className="text-purple-500" />}
                  title="Physics & Formula Lab"
                  detail="Optics, Orbits, Mechanics"
                />
                <PreviewTile
                  icon={<Beaker size={17} className="text-orange-500" />}
                  title="Chemistry Bench"
                  detail="3D Molecules & Titration"
                />
                <PreviewTile
                  icon={<Dna size={17} className="text-emerald-500" />}
                  title="Biolab Atlas"
                  detail="3D Cell & Microscope"
                />
                <PreviewTile
                  icon={<Calculator size={17} className="text-sky-500" />}
                  title="Math & Circuits"
                  detail="Grapher & Oscilloscope"
                />
              </div>

              <div className="p-4 rounded-2xl bg-muted/50 border border-border flex items-center justify-between gap-3">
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
                  onClick={handleGetStarted}
                  className="px-3 py-1.5 rounded-lg bg-primary text-primary-foreground text-xs font-semibold shrink-0 cursor-pointer hover:opacity-90"
                >
                  Enter
                </button>
              </div>
            </div>
          </motion.div>
        </div>
      </section>

      {/* Core Modules Feature Grid */}
      <section className="py-16 sm:py-24 px-6 max-w-7xl mx-auto">
        <div className="max-w-2xl mb-12 space-y-2">
          <p className="text-xs font-bold uppercase tracking-widest text-primary">Core Capabilities</p>
          <h2 className="text-3xl sm:text-4xl font-bold tracking-tight text-foreground">
            Everything needed for conceptual clarity and board exams
          </h2>
          <p className="text-sm sm:text-base text-muted-foreground">
            Built for daily practice, visual experimentation, and collaborative classroom challenges.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          <FeatureCard
            icon={<FlaskConical className="w-6 h-6 text-primary" />}
            title="Virtual STEM Labs & Formula Studio"
            description="Experiment with 3D molecules, acid-base titrations, optical lenses, cell organelles, Python algorithms, and interactive offline unit-aware formula solvers inside every lab."
          />
          <FeatureCard
            icon={<FileCheck2 className="w-6 h-6 text-emerald-500" />}
            title="Handwritten Paper Grader & Mock Exams"
            description="Snap a photo of handwritten math or physics work for line-by-line examiner feedback, custom marks & board options, plus timed Section A/B/C mock exams."
          />
          <FeatureCard
            icon={<Swords className="w-6 h-6 text-sky-500" />}
            title="Multi-Student Compete Arena"
            description="Create a 4-digit room code so classmates can compete together in real time across MCQs, shared Board Exams, or AI-evaluated Oral Viva Interviews."
          />
          <FeatureCard
            icon={<Mic className="w-6 h-6 text-orange-500" />}
            title="Chatbot Lumi & Multilingual Voice"
            description="Practice oral viva examinations, listen to concept explanations in natural Sindhi, Urdu, and English, and organize your daily targets in your Dashboard Study Planner."
          />
        </div>
      </section>

      {/* Clean Call to Action Banner */}
      <section className="pb-20 px-6">
        <div className="max-w-5xl mx-auto p-8 sm:p-14 rounded-3xl bg-card border border-border shadow-sm flex flex-col md:flex-row items-center justify-between gap-6">
          <div className="space-y-2 text-center md:text-left">
            <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-foreground">
              Ready to step inside your study workspace?
            </h2>
            <p className="text-sm text-muted-foreground max-w-xl">
              Sign in to launch virtual labs, check your AI Learning Twin progress, and compete with classmates.
            </p>
          </div>
          <button
            type="button"
            onClick={handleGetStarted}
            className="px-7 py-3.5 rounded-xl bg-primary text-primary-foreground font-bold text-sm hover:opacity-90 transition-opacity whitespace-nowrap shrink-0 cursor-pointer"
          >
            {user ? 'Open Dashboard' : 'Start Learning Now'}
          </button>
        </div>
      </section>

      <Footer />
    </div>
  );
}

function PreviewTile({
  icon,
  title,
  detail,
}: {
  icon: React.ReactNode;
  title: string;
  detail: string;
}) {
  return (
    <div className="p-3.5 rounded-2xl bg-muted/40 border border-border/80 space-y-1.5">
      <div className="w-8 h-8 rounded-lg bg-card border border-border flex items-center justify-center">
        {icon}
      </div>
      <p className="text-xs font-bold text-foreground leading-tight">{title}</p>
      <p className="text-[11px] text-muted-foreground leading-tight">{detail}</p>
    </div>
  );
}

function FeatureCard({
  icon,
  title,
  description,
}: {
  icon: React.ReactNode;
  title: string;
  description: string;
}) {
  return (
    <div className="p-7 rounded-2xl border border-border bg-card hover:border-foreground/25 transition-colors space-y-3">
      <div className="w-11 h-11 rounded-xl bg-muted flex items-center justify-center">
        {icon}
      </div>
      <h3 className="text-lg font-bold tracking-tight text-foreground">{title}</h3>
      <p className="text-sm text-muted-foreground leading-relaxed">{description}</p>
    </div>
  );
}
