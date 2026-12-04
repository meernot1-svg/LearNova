import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { motion, AnimatePresence } from 'motion/react';
import {
  User,
  Shield,
  Phone,
  MapPin,
  AtSign,
  Briefcase,
  GraduationCap,
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
} from 'lucide-react';
import { useAuth } from '../hooks/useAuth';
import { dbService, isAdminEmail } from '../services/db';
import { UserRole } from '../types';

const EASE_OUT_EXPO = [0.16, 1, 0.3, 1] as const;

export default function Registration() {
  const { user, profile, refreshProfile } = useAuth();
  const navigate = useNavigate();
  const [loading, setLoading] = useState(false);
  const [role, setRole] = useState<UserRole | null>(null);
  const canSelfRegisterMentor = isAdminEmail(user?.email);

  React.useEffect(() => {
    if (profile) {
      navigate('/dashboard');
    }
  }, [profile, navigate]);

  const [formData, setFormData] = useState({
    username: '',
    fullName: '',
    fatherName: '',
    phone: '',
    address: '',
  });

  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || !role) return;

    if (!navigator.onLine) {
      setError('You appear to be offline. Please check your internet connection before completing setup.');
      return;
    }

    setLoading(true);
    setError(null);
    try {
      await dbService.createUserProfile({
        uid: user.uid,
        email: user.email || '',
        displayName: formData.fullName,
        username: formData.username,
        fullName: formData.fullName,
        fatherName: formData.fatherName,
        phone: formData.phone,
        address: formData.address,
        role: canSelfRegisterMentor ? role : 'Student',
        achievements: [],
        createdAt: new Date(),
      });

      await refreshProfile();
      navigate('/dashboard');
    } catch (err: any) {
      let friendly = err?.message || 'Registration failed. Please check your connection and try again.';
      try {
        const parsed = JSON.parse(friendly);
        if (parsed?.error) friendly = parsed.error;
      } catch {
        // Not JSON
      }
      setError(`Registration failed: ${friendly}`);
    } finally {
      setLoading(false);
    }
  };

  if (!role) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-background px-6 py-12 relative overflow-hidden">
        <div className="absolute inset-0 hero-grid-bg opacity-50 pointer-events-none" />
        <div className="max-w-4xl w-full text-center relative z-10">
          <motion.div
            initial={{ opacity: 0, y: 18 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.5, ease: EASE_OUT_EXPO }}
          >
            <h1 className="text-4xl md:text-5xl font-bold mb-4 tracking-tight text-foreground">
              Choose Your <span className="text-primary">Role</span>
            </h1>
            <p className="text-base md:text-lg text-muted-foreground mb-12 max-w-xl mx-auto">
              Select how you will use LearNova so we can set up your personalized study workspace.
            </p>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-6 text-left">
              <motion.button
                type="button"
                whileHover={{ y: -4 }}
                whileTap={{ scale: 0.985 }}
                transition={{ duration: 0.25, ease: EASE_OUT_EXPO }}
                onClick={() => {
                  if (!canSelfRegisterMentor) {
                    setError('Mentor accounts are verified by an administrator. Registering as Student — an admin can upgrade your role later.');
                    setRole('Student');
                    return;
                  }
                  setRole('Mentor');
                }}
                className="group p-8 sm:p-10 bg-card border border-border rounded-3xl hover:border-primary/60 hover:shadow-xl transition-all relative overflow-hidden shadow-sm cursor-pointer flex flex-col justify-between"
              >
                <div>
                  <div className="mb-6 w-14 h-14 rounded-2xl bg-muted flex items-center justify-center text-muted-foreground group-hover:bg-primary group-hover:text-primary-foreground transition-colors">
                    <Briefcase className="w-7 h-7 transition-transform group-hover:scale-105" />
                  </div>
                  <h3 className="text-2xl font-bold mb-2.5 text-foreground">Mentor</h3>
                  <p className="text-sm text-muted-foreground leading-relaxed mb-4">
                    Share lessons, upload notes and videos, manage announcements, and track student progress.
                  </p>
                </div>
                <div className="flex items-center justify-between pt-4 border-t border-border/60">
                  <span className="text-xs font-semibold text-primary">
                    {canSelfRegisterMentor ? 'Select Mentor →' : 'Requires admin approval'}
                  </span>
                  <ArrowRight size={16} className="text-primary transition-transform group-hover:translate-x-1" />
                </div>
              </motion.button>

              <motion.button
                type="button"
                whileHover={{ y: -4 }}
                whileTap={{ scale: 0.985 }}
                transition={{ duration: 0.25, ease: EASE_OUT_EXPO }}
                onClick={() => setRole('Student')}
                className="group p-8 sm:p-10 bg-card border-2 border-primary/35 rounded-3xl hover:border-primary hover:shadow-xl transition-all relative overflow-hidden shadow-md cursor-pointer flex flex-col justify-between"
              >
                <div>
                  <div className="mb-6 w-14 h-14 rounded-2xl bg-primary/12 flex items-center justify-center text-primary group-hover:bg-primary group-hover:text-primary-foreground transition-colors">
                    <GraduationCap className="w-7 h-7 transition-transform group-hover:scale-105" />
                  </div>
                  <h3 className="text-2xl font-bold mb-2.5 text-foreground">Student</h3>
                  <p className="text-sm text-muted-foreground leading-relaxed mb-4">
                    Explore interactive 3D labs, solve step-by-step problems with Lumi, and prepare for exams.
                  </p>
                </div>
                <div className="flex items-center justify-between pt-4 border-t border-border/60">
                  <span className="text-xs font-semibold text-primary">Continue as Student</span>
                  <ArrowRight size={16} className="text-primary transition-transform group-hover:translate-x-1" />
                </div>
              </motion.button>
            </div>
          </motion.div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen flex items-center justify-center bg-background px-6 py-10 relative overflow-hidden">
      <div className="absolute inset-0 hero-grid-bg opacity-45 pointer-events-none" />
      <motion.div
        initial={{ opacity: 0, y: 18, scale: 0.98 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        transition={{ duration: 0.45, ease: EASE_OUT_EXPO }}
        className="max-w-2xl w-full bg-card rounded-3xl p-8 sm:p-12 shadow-2xl border border-border relative z-10"
      >
        <div className="mb-8">
          <button
            type="button"
            onClick={() => setRole(null)}
            className="inline-flex items-center gap-1.5 text-muted-foreground font-semibold text-xs mb-4 hover:text-primary transition-colors cursor-pointer"
          >
            <ArrowLeft size={14} />
            <span>Change role ({role})</span>
          </button>
          <h2 className="text-3xl sm:text-4xl font-bold tracking-tight text-foreground">
            Complete Your Profile
          </h2>
          <p className="text-sm text-muted-foreground mt-1.5">
            Fill in your student details below to personalize your LearNova dashboard.
          </p>
        </div>

        <form onSubmit={handleSubmit} className="space-y-6">
          <AnimatePresence mode="wait">
            {error && (
              <motion.div
                key={error}
                initial={{ opacity: 0, y: -6 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -6 }}
                className="p-4 bg-red-500/10 border border-red-500/25 rounded-2xl text-red-600 dark:text-red-400 text-xs font-medium leading-relaxed"
              >
                {error}
              </motion.div>
            )}
          </AnimatePresence>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            <div className="space-y-2">
              <label className="text-xs font-semibold text-muted-foreground flex items-center gap-1.5">
                <AtSign size={14} className="text-primary" />
                <span>Username</span>
              </label>
              <input
                required
                value={formData.username}
                onChange={(e) => setFormData({ ...formData, username: e.target.value })}
                className="w-full bg-muted/40 border border-border rounded-xl px-4 py-3.5 text-sm font-medium focus:outline-none focus:ring-2 focus:ring-primary/30 focus:border-primary transition-all"
                placeholder="e.g. ali_khan_09"
              />
            </div>
            <div className="space-y-2">
              <label className="text-xs font-semibold text-muted-foreground flex items-center gap-1.5">
                <User size={14} className="text-primary" />
                <span>Full Name</span>
              </label>
              <input
                required
                value={formData.fullName}
                onChange={(e) => setFormData({ ...formData, fullName: e.target.value })}
                className="w-full bg-muted/40 border border-border rounded-xl px-4 py-3.5 text-sm font-medium focus:outline-none focus:ring-2 focus:ring-primary/30 focus:border-primary transition-all"
                placeholder="First and last name"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            <div className="space-y-2">
              <label className="text-xs font-semibold text-muted-foreground flex items-center gap-1.5">
                <Shield size={14} className="text-primary" />
                <span>Parent / Guardian Name</span>
              </label>
              <input
                value={formData.fatherName}
                onChange={(e) => setFormData({ ...formData, fatherName: e.target.value })}
                className="w-full bg-muted/40 border border-border rounded-xl px-4 py-3.5 text-sm font-medium focus:outline-none focus:ring-2 focus:ring-primary/30 focus:border-primary transition-all"
                placeholder="Optional"
              />
            </div>
            <div className="space-y-2">
              <label className="text-xs font-semibold text-muted-foreground flex items-center gap-1.5">
                <Phone size={14} className="text-primary" />
                <span>Phone Number</span>
              </label>
              <input
                value={formData.phone}
                onChange={(e) => setFormData({ ...formData, phone: e.target.value })}
                className="w-full bg-muted/40 border border-border rounded-xl px-4 py-3.5 text-sm font-medium focus:outline-none focus:ring-2 focus:ring-primary/30 focus:border-primary transition-all"
                placeholder="+92 300 0000000"
              />
            </div>
          </div>

          <div className="space-y-2">
            <label className="text-xs font-semibold text-muted-foreground flex items-center gap-1.5">
              <MapPin size={14} className="text-primary" />
              <span>City or School District</span>
            </label>
            <input
              value={formData.address}
              onChange={(e) => setFormData({ ...formData, address: e.target.value })}
              className="w-full bg-muted/40 border border-border rounded-xl px-4 py-3.5 text-sm font-medium focus:outline-none focus:ring-2 focus:ring-primary/30 focus:border-primary transition-all"
              placeholder="Your city or district"
            />
          </div>

          <motion.button
            type="submit"
            disabled={loading}
            whileHover={loading ? undefined : { y: -1 }}
            whileTap={loading ? undefined : { scale: 0.985 }}
            className="w-full py-4 bg-primary text-primary-foreground font-semibold text-sm rounded-2xl hover:shadow-xl hover:shadow-primary/25 transition-all disabled:opacity-50 mt-2 shadow-lg shadow-primary/20 cta-shimmer flex items-center justify-center gap-2 cursor-pointer"
          >
            <CheckCircle2 size={18} />
            <span>{loading ? 'Creating Profile...' : 'Complete Registration'}</span>
          </motion.button>
        </form>
      </motion.div>
    </div>
  );
}
