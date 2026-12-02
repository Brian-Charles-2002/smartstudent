'use client';

import { useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import {
  ChevronDown,
  ChevronUp,
  Eye,
  EyeOff,
  GraduationCap,
  Lock,
  Mail,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import type { Role } from '@/lib/auth/session';

const SHOW_DEMO_ACCOUNTS = process.env.NEXT_PUBLIC_SHOW_DEMO_ACCOUNTS === 'true';

const ROLE_HOME: Record<Role, string> = {
  ADMIN: '/admin',
  TEACHER: '/teacher',
  STUDENT: '/student',
};

const DEMO_ACCOUNTS: Array<{
  role: Role;
  label: string;
  name: string;
  email: string;
  password: string;
  badgeClass: string;
}> = [
  {
    role: 'ADMIN',
    label: 'School Head / Admin',
    name: 'Mrs. Rudo Chimonyo',
    email: 'admin@edupulse.local',
    password: 'DemoPass123!',
    badgeClass: 'bg-indigo-50 text-indigo-700 border-indigo-200',
  },
  {
    role: 'TEACHER',
    label: 'Teacher · Form 4 Sci',
    name: 'Mr. Farai Chikwanda',
    email: 'mr.chikwanda@edupulse.local',
    password: 'DemoPass123!',
    badgeClass: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  },
  {
    role: 'TEACHER',
    label: 'Teacher · Upper 6',
    name: 'Ms. Nomsa Dube',
    email: 'ms.dube@edupulse.local',
    password: 'DemoPass123!',
    badgeClass: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  },
  {
    role: 'STUDENT',
    label: 'Student · Grade 6 East',
    name: 'Tendai Mupfumi',
    email: 'student1@edupulse.local',
    password: 'DemoPass123!',
    badgeClass: 'bg-sky-50 text-sky-700 border-sky-200',
  },
  {
    role: 'STUDENT',
    label: 'Boarder · Grade 6 East',
    name: 'Rumbidzai Sibanda',
    email: 'student2@edupulse.local',
    password: 'DemoPass123!',
    badgeClass: 'bg-sky-50 text-sky-700 border-sky-200',
  },
  {
    role: 'STUDENT',
    label: 'Student · Form 4 Sci',
    name: 'Takudzwa Mazorodze',
    email: 'student9@edupulse.local',
    password: 'DemoPass123!',
    badgeClass: 'bg-sky-50 text-sky-700 border-sky-200',
  },
];

export default function LoginPage() {
  const router = useRouter();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [demoOpen, setDemoOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setSubmitting(true);

    try {
      const response = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: email.trim(), password }),
      });

      const data = (await response.json().catch(() => ({}))) as {
        user?: { role?: Role };
        error?: string;
      };

      if (!response.ok) {
        setError(data.error ?? 'Invalid email or password');
        return;
      }

      const role = data.user?.role;
      const target = role && role in ROLE_HOME ? ROLE_HOME[role] : '/';
      router.push(target);
      router.refresh();
    } catch {
      setError('Unable to reach authentication service. Please try again.');
    } finally {
      setSubmitting(false);
    }
  }

  function fillDemoAccount(demoEmail: string, demoPassword: string) {
    setEmail(demoEmail);
    setPassword(demoPassword);
    setError(null);
  }

  return (
    <div className="flex min-h-screen flex-col justify-center bg-gradient-to-br from-slate-50 via-indigo-50/40 to-sky-50/50 px-4 py-12 sm:px-6 lg:px-8">
      <div className="mx-auto w-full max-w-md space-y-6">
        <div className="text-center">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-indigo-600 text-white shadow-md shadow-indigo-600/20">
            <GraduationCap className="h-6 w-6" aria-hidden="true" />
          </div>
          <h1 className="mt-4 text-2xl font-bold tracking-tight text-slate-900">
            Sign in to EduPulse
          </h1>
          <p className="mt-1.5 text-sm text-slate-600">
            Zimbabwean Grade 1–Form 6 School Operations &amp; ZIMSEC Analytics
          </p>
        </div>

        <div className="rounded-2xl border border-slate-200/90 bg-white p-6 shadow-sm sm:p-8">
          <form onSubmit={handleSubmit} className="space-y-4">
            {error ? (
              <div
                role="alert"
                className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-sm text-rose-800"
              >
                {error}
              </div>
            ) : null}

            <div>
              <label htmlFor="email" className="block text-sm font-medium text-slate-700">
                Email address
              </label>
              <div className="relative mt-1.5">
                <Mail
                  className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400"
                  aria-hidden="true"
                />
                <input
                  id="email"
                  name="email"
                  type="email"
                  autoComplete="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="you@edupulse.local"
                  className="w-full rounded-xl border border-slate-300 bg-white py-2.5 pr-3.5 pl-9 text-sm text-slate-900 placeholder:text-slate-400 focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20 focus:outline-none"
                />
              </div>
            </div>

            <div>
              <label htmlFor="password" className="block text-sm font-medium text-slate-700">
                Password
              </label>
              <div className="relative mt-1.5">
                <Lock
                  className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400"
                  aria-hidden="true"
                />
                <input
                  id="password"
                  name="password"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="current-password"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Enter your password"
                  className="w-full rounded-xl border border-slate-300 bg-white py-2.5 pr-10 pl-9 text-sm text-slate-900 placeholder:text-slate-400 focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20 focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                  className="absolute top-1/2 right-2.5 -translate-y-1/2 rounded-md p-1 text-slate-400 hover:text-slate-600"
                >
                  {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="flex w-full items-center justify-center gap-2 rounded-xl bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-indigo-700 focus:ring-2 focus:ring-indigo-500 focus:ring-offset-2 focus:outline-none disabled:cursor-not-allowed disabled:opacity-60"
            >
              <ShieldCheck className="h-4 w-4" aria-hidden="true" />
              {submitting ? 'Signing in...' : 'Sign in'}
            </button>
          </form>

          {SHOW_DEMO_ACCOUNTS ? (
            <div className="mt-6 border-t border-slate-200 pt-5">
              <button
                type="button"
                onClick={() => setDemoOpen((prev) => !prev)}
                aria-expanded={demoOpen}
                className="flex w-full items-center justify-between rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-left text-xs font-semibold text-slate-700 transition hover:bg-slate-100"
              >
                <span className="flex items-center gap-2">
                  <Sparkles className="h-3.5 w-3.5 text-indigo-600" aria-hidden="true" />
                  Demo Accounts
                </span>
                {demoOpen ? (
                  <ChevronUp className="h-4 w-4 text-slate-500" />
                ) : (
                  <ChevronDown className="h-4 w-4 text-slate-500" />
                )}
              </button>

              {demoOpen ? (
                <div className="mt-3 space-y-2">
                  <p className="text-[11px] text-slate-500">
                    Click a role to populate credentials, then click Sign in.
                  </p>
                  <div className="grid gap-2">
                    {DEMO_ACCOUNTS.map((account) => (
                      <button
                        key={account.email}
                        type="button"
                        onClick={() => fillDemoAccount(account.email, account.password)}
                        className="flex items-center justify-between rounded-xl border border-slate-200 bg-white px-3 py-2 text-left transition hover:border-indigo-300 hover:bg-indigo-50/40"
                      >
                        <div className="min-w-0">
                          <p className="text-xs font-semibold text-slate-900">{account.name}</p>
                          <p className="truncate text-[11px] text-slate-500">{account.email}</p>
                        </div>
                        <span
                          className={`shrink-0 rounded-md border px-2 py-0.5 text-[10px] font-semibold ${account.badgeClass}`}
                        >
                          {account.label}
                        </span>
                      </button>
                    ))}
                  </div>
                </div>
              ) : null}
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}
