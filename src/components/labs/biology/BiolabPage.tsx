import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  ArrowRight,
  Check,
  ChevronDown,
  ChevronRight,
  Clock,
  Dna,
  FlaskConical,
  Microscope,
  Puzzle,
  Share2,
} from 'lucide-react';
import Cell3DLab from './Cell3DLab';
import BuildCellLab from './BuildCellLab';
import VirtualLab from '../../VirtualLab';
import ExperimentCountdownTimer from '../../ExperimentCountdownTimer';
import { cn } from '../../../lib/utils';

export type BiolabMode = 'cell' | 'build-cell' | 'wetlab';

interface BiolabPageProps {
  activeMode: BiolabMode;
  onModeChange: (mode: BiolabMode) => void;
  onLogTimedSession: (elapsedSeconds: number) => void;
}

const EXPLORE_SYSTEMS: Array<{
  title: string;
  mode: BiolabMode;
  structures: string;
}> = [
  {
    title: 'Eukaryotic Animal Cell',
    mode: 'cell',
    structures:
      'Nucleus, Nuclear envelope, Nucleolus, Mitochondria, Cristae, Rough endoplasmic reticulum, Smooth endoplasmic reticulum, Golgi apparatus, Lysosomes, Peroxisomes, Centrosome, 80S Ribosomes, Plasma membrane',
  },
  {
    title: 'Plant Cell & Plastids',
    mode: 'cell',
    structures:
      'Cellulose cell wall, Middle lamella, Chloroplasts, Thylakoid grana, Stroma lamellae, Central vacuole, Tonoplast membrane, Plasmodesmata channels, Amyloplasts',
  },
  {
    title: 'Prokaryotic Bacteria',
    mode: 'cell',
    structures:
      'Polysaccharide capsule, Peptidoglycan cell wall, Nucleoid chromosome, Circular plasmids, 70S Ribosomes, Cytoplasm, Pili filaments, Rotating flagellum',
  },
  {
    title: 'Organelle Architecture Challenge',
    mode: 'build-cell',
    structures:
      'Interactive blueprint placement across Animal, Plant, and Prokaryotic targets with real-time accuracy scoring and functional diagnostics',
  },
  {
    title: 'Compound Light Microscopy',
    mode: 'wetlab',
    structures:
      'Ocular 10x lens, Revolving 4x / 10x / 40x / 100x oil objectives, Mechanical stage, Iris diaphragm condenser, Fine & coarse focus calibration',
  },
  {
    title: 'Membrane Transport & Osmosis',
    mode: 'wetlab',
    structures:
      'Phospholipid bilayer, Aquaporin pores, Hypotonic turgidity, Isotonic equilibrium, Hypertonic crenation and plasmolysis curves',
  },
  {
    title: 'Molecular Genetics & DNA Extraction',
    mode: 'wetlab',
    structures:
      'Detergent lysis buffer, Membrane lipid disruption, Protease enzyme digestion, Chilled ethanol precipitation, Visible genomic DNA strands',
  },
  {
    title: 'Cellular Bioenergetics & Division',
    mode: 'build-cell',
    structures:
      'Glycolysis pyruvate pathways, Mitochondrial ATP synthase proton gradient, Photosystem II light reactions, Mitotic spindle & cytokinesis phases',
  },
];

const FAQ_ITEMS = [
  {
    q: 'What is Biolab?',
    a: 'Biolab is an interactive cellular biology and wet-lab simulation suite inside LearNova. It runs directly in your browser with interactive 3D cell models, organelle assembly challenges, compound microscopy, osmosis chambers, and DNA extraction benches.',
  },
  {
    q: 'Does Biolab require any downloads or plugins?',
    a: 'No. Biolab runs natively in desktop and mobile browsers using hardware-accelerated WebGL and SVG instrumentation—nothing to install and works seamlessly across screens.',
  },
  {
    q: 'What can I explore inside Biolab?',
    a: 'You can inspect Eukaryotic Animal Cells, Plant Cells, Prokaryotic Bacteria, build cell blueprints from scratch, focus compound microscope slides, run tonicity/osmosis trials, and precipitate DNA strands.',
  },
  {
    q: 'Can I save my practical lab results?',
    a: 'Yes. Both timed study sessions and completed wet-lab experiments save automatically to your LearNova student progress tracker so you can monitor biology mastery on your dashboard.',
  },
];

export default function BiolabPage({
  activeMode,
  onModeChange,
  onLogTimedSession,
}: BiolabPageProps) {
  const navigate = useNavigate();
  const [copiedShare, setCopiedShare] = useState(false);
  const [showTimerBar, setShowTimerBar] = useState(false);

  const handleShare = async () => {
    try {
      await navigator.clipboard?.writeText(window.location.href);
      setCopiedShare(true);
      window.setTimeout(() => setCopiedShare(false), 2200);
    } catch {
      setCopiedShare(false);
    }
  };

  const scrollToAbout = () => {
    document.getElementById('biolab-about')?.scrollIntoView({ behavior: 'smooth' });
  };

  const activeTitle =
    activeMode === 'cell'
      ? 'Cell 3D Explorer'
      : activeMode === 'build-cell'
        ? 'Organelle Builder'
        : 'Microscope & Wet Lab';

  return (
    <div className="space-y-0 font-sans">
      {/* StudyFi-inspired Full-Viewport Simulation Shell adapted for Biolab (Botanical Emerald Theme) */}
      <section className="flex min-h-[78dvh] flex-col overflow-hidden rounded-[28px] border border-emerald-500/20 bg-card shadow-sm">
        {/* Compact 54px Top Lab Chrome */}
        <header className="flex min-h-[54px] shrink-0 flex-wrap items-center justify-between gap-2 border-b border-border bg-background/95 px-3 py-1.5 backdrop-blur-sm md:flex-nowrap md:px-4">
          <div className="flex min-w-0 items-center gap-2">
            <button
              type="button"
              onClick={() => onModeChange('cell')}
              aria-label="Biolab Home"
              className="flex size-9 shrink-0 items-center justify-center rounded-full bg-emerald-600/12 text-emerald-600 transition-colors hover:bg-emerald-600/20 dark:text-emerald-400"
            >
              <Dna size={18} />
            </button>

            <nav aria-label="Breadcrumb" className="min-w-0">
              <ol className="flex min-w-0 items-center gap-1 text-sm">
                <li className="shrink-0">
                  <button
                    type="button"
                    onClick={scrollToAbout}
                    className="rounded-md px-1.5 py-1 font-semibold text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                  >
                    Biolab
                  </button>
                </li>
                <li aria-hidden="true" className="shrink-0 text-muted-foreground">
                  <ChevronRight size={15} />
                </li>
                <li aria-current="page" className="min-w-0">
                  <span className="block truncate text-sm font-semibold text-foreground md:text-base">
                    {activeTitle}
                  </span>
                </li>
              </ol>
            </nav>
          </div>

          {/* Mode Switcher Tabs (Centered/Responsive) */}
          <div className="order-3 flex w-full items-center gap-1 overflow-x-auto rounded-full border border-border bg-muted/70 p-1 md:order-2 md:w-auto">
            {[
              { id: 'cell' as const, label: 'Cell 3D', icon: Dna },
              { id: 'build-cell' as const, label: 'Build a Cell', icon: Puzzle },
              { id: 'wetlab' as const, label: 'Microscope Lab', icon: Microscope },
            ].map((item) => {
              const Icon = item.icon;
              const isActive = activeMode === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => onModeChange(item.id)}
                  className={cn(
                    'inline-flex flex-1 items-center justify-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap md:flex-initial',
                    isActive
                      ? 'bg-emerald-600 text-white shadow-sm'
                      : 'text-muted-foreground hover:text-foreground'
                  )}
                >
                  <Icon size={13} />
                  <span>{item.label}</span>
                </button>
              );
            })}
          </div>

          {/* Right Toolbar Actions */}
          <div className="order-2 flex shrink-0 items-center gap-1.5 md:order-3">
            {activeMode !== 'wetlab' && (
              <button
                type="button"
                onClick={() => setShowTimerBar((v) => !v)}
                aria-label="Toggle Practical Timer"
                className={cn(
                  'inline-flex h-9 items-center gap-1.5 rounded-full border px-3 text-xs font-semibold transition-colors',
                  showTimerBar
                    ? 'border-emerald-500/40 bg-emerald-500/12 text-emerald-700 dark:text-emerald-300'
                    : 'border-border text-muted-foreground hover:bg-muted hover:text-foreground'
                )}
              >
                <Clock size={14} />
                <span className="hidden sm:inline">Timer</span>
              </button>
            )}

            <button
              type="button"
              onClick={handleShare}
              aria-label="Copy Biolab link"
              className="inline-flex h-9 items-center justify-center gap-1.5 rounded-full px-3 text-xs font-semibold text-foreground transition-colors hover:bg-muted"
            >
              {copiedShare ? <Check size={14} className="text-emerald-500" /> : <Share2 size={14} />}
              <span className="hidden lg:inline">{copiedShare ? 'Copied' : 'Share'}</span>
            </button>

            <button
              type="button"
              onClick={() => navigate('/mcqs')}
              className="hidden h-9 shrink-0 items-center rounded-full bg-emerald-600 px-4 text-xs font-semibold text-white transition-colors hover:bg-emerald-500 sm:inline-flex"
            >
              QuizCraft Studio
            </button>
          </div>
        </header>

        {/* Optional Collapsible Practical Countdown Bar */}
        {showTimerBar && activeMode !== 'wetlab' && (
          <div className="border-b border-border bg-muted/30 px-4 py-2.5">
            <ExperimentCountdownTimer
              subject="biology"
              onLogTimedSession={onLogTimedSession}
            />
          </div>
        )}

        {/* Interactive Simulation Viewport */}
        <div className="relative min-h-[540px] flex-1 bg-gradient-to-b from-emerald-500/[0.03] to-background p-3 sm:p-5">
          {activeMode === 'cell' && <Cell3DLab />}
          {activeMode === 'build-cell' && <BuildCellLab />}
          {activeMode === 'wetlab' && (
            <VirtualLab initialSubject="biology" hideSwitcher initialViewMode="lab" />
          )}
        </div>

        {/* Bottom Anchor Strip matching StudyFi "About this lab" bar */}
        <button
          type="button"
          onClick={scrollToAbout}
          className="flex h-10 shrink-0 items-center justify-center gap-1.5 border-t border-border bg-background text-xs font-semibold text-muted-foreground transition-colors hover:bg-muted/40 hover:text-foreground"
        >
          <span>About this lab</span>
          <ChevronDown size={15} />
        </button>
      </section>

      {/* Editorial Structured Biology Catalog & FAQ (Clean single reading column matching StudyFi cadence) */}
      <article
        id="biolab-about"
        className="mx-auto flex w-full max-w-4xl scroll-mt-6 flex-col gap-12 px-2 pb-12 pt-12 md:px-6"
      >
        <header className="flex flex-col gap-4">
          <span className="inline-flex w-fit items-center gap-1.5 rounded-full bg-emerald-500/12 px-3 py-1 text-xs font-semibold uppercase tracking-wider text-emerald-700 dark:text-emerald-300">
            <FlaskConical size={14} />
            <span>Biolab · Cellular &amp; Wet-Lab Suite</span>
          </span>

          <h2 className="text-3xl font-bold leading-tight tracking-tight text-foreground md:text-[42px]">
            Biolab Living Systems Atlas
          </h2>

          <p className="text-base leading-relaxed text-foreground/90 md:text-lg">
            Biolab is an interactive cellular biology simulation workbench built for rapid visual mastery.
            Explore 3D eukaryotic and prokaryotic cells, construct organellar assemblies, inspect slides under
            variable-objective light microscopes, and isolate genetic material right inside your browser.
          </p>

          <p className="text-base font-medium text-emerald-700 dark:text-emerald-400">
            8 interactive modules · 85+ cellular &amp; molecular structures
          </p>
        </header>

        {/* What you can explore — clean structured grid */}
        <section aria-labelledby="biolab-explore-heading" className="flex flex-col gap-6">
          <h3 id="biolab-explore-heading" className="text-2xl font-bold tracking-tight text-foreground">
            What you can explore
          </h3>

          <div className="grid grid-cols-1 gap-x-10 gap-y-7 md:grid-cols-2">
            {EXPLORE_SYSTEMS.map((sys) => (
              <section
                key={sys.title}
                className="flex flex-col justify-between gap-2.5 rounded-2xl border border-border/80 bg-card/70 p-5 transition-colors hover:border-emerald-500/40"
              >
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <h4 className="text-lg font-semibold leading-snug text-foreground">{sys.title}</h4>
                    <button
                      type="button"
                      onClick={() => {
                        onModeChange(sys.mode);
                        window.scrollTo({ top: 0, behavior: 'smooth' });
                      }}
                      className="shrink-0 rounded-full bg-emerald-500/12 px-2.5 py-1 text-[11px] font-semibold text-emerald-700 transition-colors hover:bg-emerald-600 hover:text-white dark:text-emerald-300"
                    >
                      Launch
                    </button>
                  </div>
                  <p className="text-sm leading-relaxed text-muted-foreground">{sys.structures}</p>
                </div>
              </section>
            ))}
          </div>
        </section>

        {/* Frequently Asked Questions — clean horizontal divider layout */}
        <section aria-labelledby="biolab-faq-heading" className="flex flex-col gap-4">
          <h3 id="biolab-faq-heading" className="text-2xl font-bold tracking-tight text-foreground">
            Frequently asked questions
          </h3>

          <div className="flex flex-col divide-y divide-border border-y border-border">
            {FAQ_ITEMS.map((item) => (
              <div key={item.q} className="flex flex-col gap-1.5 py-4">
                <h4 className="text-base font-semibold text-foreground">{item.q}</h4>
                <p className="text-sm leading-relaxed text-muted-foreground">{item.a}</p>
              </div>
            ))}
          </div>
        </section>

        {/* Rounded CTA Banner matching reference bottom card */}
        <section className="flex flex-col items-start gap-5 rounded-[28px] border border-emerald-500/25 bg-emerald-500/[0.06] p-6 md:flex-row md:items-center md:justify-between md:p-8">
          <div className="flex max-w-xl flex-col gap-2">
            <h3 className="text-2xl font-bold leading-tight text-foreground">
              Studying for your biology exam?
            </h3>
            <p className="text-sm leading-relaxed text-muted-foreground md:text-base">
              Turn your biology notes into timed MCQ challenges, visual mind maps, or audio study podcasts inside QuizCraft Studio and LearnLab Hub.
            </p>
          </div>

          <button
            type="button"
            onClick={() => navigate('/mcqs')}
            className="inline-flex min-h-11 shrink-0 items-center gap-2 rounded-full bg-emerald-600 px-6 text-sm font-semibold text-white transition-colors hover:bg-emerald-500"
          >
            <span>Open QuizCraft Studio</span>
            <ArrowRight size={17} />
          </button>
        </section>
      </article>
    </div>
  );
}
