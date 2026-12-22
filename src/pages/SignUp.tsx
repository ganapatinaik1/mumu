import React, { useState, useEffect } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Music, Mail, Lock, User, AtSign, Loader2, Sparkles, Check, X, Eye, EyeOff } from 'lucide-react';
import { signUpUser, startGoogleSignIn } from '../services/auth';
import { checkUsernameAvailability } from '../services/profile';
import { useAuth } from '../hooks/useAuth';

export const SignUp: React.FC = () => {
  const navigate = useNavigate();
  const { isConfigured } = useAuth();

  const [username, setUsername] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);

  const [loading, setLoading] = useState(false);
  const [googleLoading, setGoogleLoading] = useState(false);
  const [regError, setRegError] = useState<string | null>(null);
  const [regSuccess, setRegSuccess] = useState(false);

  const [usernameStatus, setUsernameStatus] = useState<'idle' | 'checking' | 'available' | 'invalid' | 'taken'>('idle');
  const [usernameError, setUsernameError] = useState<string | null>(null);

  useEffect(() => {
    if (!isConfigured) return;
    
    const cleanUsername = username.toLowerCase().trim();
    if (!cleanUsername) {
      setUsernameStatus('idle');
      setUsernameError(null);
      return;
    }

    const usernameRegex = /^[a-z0-9_]{3,20}$/;
    if (!usernameRegex.test(cleanUsername)) {
      setUsernameStatus('invalid');
      setUsernameError('3-20 chars, lowercase numbers/underscores only');
      return;
    }

    setUsernameError(null);
    setUsernameStatus('checking');

    const delayDebounceFn = setTimeout(async () => {
      try {
        const isAvailable = await checkUsernameAvailability(cleanUsername);
        if (isAvailable) {
          setUsernameStatus('available');
        } else {
          setUsernameStatus('taken');
          setUsernameError('Username is already taken');
        }
      } catch (err) {
        setUsernameStatus('available');
      }
    }, 500);

    return () => clearTimeout(delayDebounceFn);
  }, [username, isConfigured]);

  const handleGoogleSignIn = () => {
    setRegError(null);
    setGoogleLoading(true);
    try {
      startGoogleSignIn();
    } catch (err: any) {
      setRegError(err?.message || 'Unable to open Google Sign-In.');
      setGoogleLoading(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setRegError(null);

    if (usernameStatus === 'invalid' || usernameStatus === 'taken') {
      setRegError('Please choose a valid & unique username.');
      return;
    }

    if (password.length < 6) {
      setRegError('Password must be at least 6 characters.');
      return;
    }

    if (password !== confirmPassword) {
      setRegError('Passwords do not match.');
      return;
    }

    setLoading(true);

    try {
      await signUpUser(
        email.trim(),
        password,
        username.toLowerCase().trim(),
        displayName.trim()
      );
      
      setRegSuccess(true);
      setTimeout(() => {
        navigate('/');
      }, 3000);
    } catch (err: any) {
      console.error('Signup error:', err);
      if (err.message.includes('unique_username')) {
        setRegError('This username is already taken (DB verification).');
      } else {
        setRegError(err.message || 'An error occurred during registration.');
      }
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-radial-gradient py-12 px-4 sm:px-6 lg:px-8 flex flex-col justify-center items-center">
      <div className="max-w-md w-full glass-card music-glow rounded-3xl p-8 border border-white/5 shadow-2xl relative overflow-hidden">
        <div className="absolute top-0 left-1/4 w-32 h-32 bg-zinc-500/10 rounded-full blur-3xl pointer-events-none"></div>
        <div className="absolute bottom-0 right-1/4 w-32 h-32 bg-zinc-600/10 rounded-full blur-3xl pointer-events-none"></div>

        <div className="flex flex-col items-center mb-8 relative">
          <div className="bg-zinc-800/30 p-4 rounded-2xl border border-zinc-500/20 mb-3 animate-pulse">
            <Music className="h-8 w-8 text-zinc-300" />
          </div>
          <h2 className="text-3xl font-extrabold text-white font-outfit tracking-tight">
            Create Account
          </h2>
          <p className="text-zinc-400 text-sm mt-2">
            Join the premium music experience
          </p>
        </div>

        {regSuccess ? (
          <div className="text-center py-8">
            <div className="mx-auto flex items-center justify-center h-16 w-16 rounded-full bg-green-950/40 border border-green-500/30 mb-4">
              <Check className="h-8 w-8 text-green-400 animate-bounce" />
            </div>
            <h3 className="text-xl font-bold text-white mb-2">Registration Successful!</h3>
            <p className="text-zinc-400 text-sm">
              Account created. If required, check your email for a validation link, or logging in automatically...
            </p>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-5 relative">
            {regError && (
              <div className="bg-red-950/40 border border-red-500/30 text-red-200 p-3.5 rounded-xl text-xs flex items-start space-x-2.5">
                <X className="h-4 w-4 mt-0.5 text-red-400 flex-shrink-0" />
                <span>{regError}</span>
              </div>
            )}

            <div>
              <label htmlFor="username" className="block text-xs font-semibold uppercase tracking-wider text-zinc-400 mb-2">
                Username <span className="text-red-500">*</span>
              </label>
              <div className="relative">
                <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-zinc-500">
                  <AtSign className="h-4 w-4" />
                </div>
                <input
                  id="username"
                  name="username"
                  type="text"
                  required
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder="john_doe"
                  disabled={loading}
                  className="block w-full pl-10 pr-10 py-3 bg-neutral-900/60 border border-white/5 rounded-xl text-white placeholder-zinc-500 focus:outline-none focus:ring-1 focus:ring-zinc-500 focus:border-zinc-500 text-sm transition-all duration-200"
                />
                
                <div className="absolute inset-y-0 right-0 pr-3.5 flex items-center pointer-events-none">
                  {usernameStatus === 'checking' && (
                    <Loader2 className="h-4 w-4 text-zinc-300 animate-spin" />
                  )}
                  {usernameStatus === 'available' && (
                    <Check className="h-4 w-4 text-green-400" />
                  )}
                  {(usernameStatus === 'invalid' || usernameStatus === 'taken') && (
                    <X className="h-4 w-4 text-red-500" />
                  )}
                </div>
              </div>
              {usernameError && (
                <p className="text-[11px] text-red-400 mt-1.5 ml-1">{usernameError}</p>
              )}
              {!usernameError && usernameStatus === 'available' && (
                <p className="text-[11px] text-green-400 mt-1.5 ml-1">Username is available</p>
              )}
            </div>

            <div>
              <label htmlFor="displayName" className="block text-xs font-semibold uppercase tracking-wider text-zinc-400 mb-2">
                Display Name
              </label>
              <div className="relative">
                <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-zinc-500">
                  <User className="h-4 w-4" />
                </div>
                <input
                  id="displayName"
                  name="displayName"
                  type="text"
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  placeholder="John Doe"
                  disabled={loading}
                  className="block w-full pl-10 py-3 bg-neutral-900/60 border border-white/5 rounded-xl text-white placeholder-zinc-500 focus:outline-none focus:ring-1 focus:ring-zinc-500 focus:border-zinc-500 text-sm transition-all duration-200"
                />
              </div>
            </div>

            <div>
              <label htmlFor="email" className="block text-xs font-semibold uppercase tracking-wider text-zinc-400 mb-2">
                Email Address <span className="text-red-500">*</span>
              </label>
              <div className="relative">
                <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-zinc-500">
                  <Mail className="h-4 w-4" />
                </div>
                <input
                  id="email"
                  name="email"
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="you@example.com"
                  disabled={loading}
                  className="block w-full pl-10 py-3 bg-neutral-900/60 border border-white/5 rounded-xl text-white placeholder-zinc-500 focus:outline-none focus:ring-1 focus:ring-zinc-500 focus:border-zinc-500 text-sm transition-all duration-200"
                />
              </div>
            </div>

            <div>
              <label htmlFor="password" className="block text-xs font-semibold uppercase tracking-wider text-zinc-400 mb-2">
                Password <span className="text-red-500">*</span>
              </label>
             <div className="relative">
               <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-zinc-500">
                 <Lock className="h-4 w-4" />
               </div>
               <input
                 id="password"
                 name="password"
                 type={showPassword ? 'text' : 'password'}
                 required
                 value={password}
                 onChange={(e) => setPassword(e.target.value)}
                 placeholder="••••••••"
                 disabled={loading}
                 className="block w-full pl-10 pr-10 py-3 bg-neutral-900/60 border border-white/5 rounded-xl text-white placeholder-zinc-500 focus:outline-none focus:ring-1 focus:ring-zinc-500 focus:border-zinc-500 text-sm transition-all duration-200"
               />
               <button
                 type="button"
                 onClick={() => setShowPassword(!showPassword)}
                 className="absolute inset-y-0 right-0 pr-3.5 flex items-center text-zinc-500 hover:text-zinc-300 transition-colors"
               >
                 {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
               </button>
             </div>
            </div>

            <div>
              <label htmlFor="confirmPassword" className="block text-xs font-semibold uppercase tracking-wider text-zinc-400 mb-2">
                Confirm Password <span className="text-red-500">*</span>
              </label>
             <div className="relative">
               <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-zinc-500">
                 <Lock className="h-4 w-4" />
               </div>
               <input
                 id="confirmPassword"
                 name="confirmPassword"
                 type={showConfirmPassword ? 'text' : 'password'}
                 required
                 value={confirmPassword}
                 onChange={(e) => setConfirmPassword(e.target.value)}
                 placeholder="••••••••"
                 disabled={loading}
                 className="block w-full pl-10 pr-10 py-3 bg-neutral-900/60 border border-white/5 rounded-xl text-white placeholder-zinc-500 focus:outline-none focus:ring-1 focus:ring-zinc-500 focus:border-zinc-500 text-sm transition-all duration-200"
               />
               <button
                 type="button"
                 onClick={() => setShowConfirmPassword(!showConfirmPassword)}
                 className="absolute inset-y-0 right-0 pr-3.5 flex items-center text-zinc-500 hover:text-zinc-300 transition-colors"
               >
                 {showConfirmPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
               </button>
             </div>
            </div>

            <button
              type="submit"
              disabled={loading || googleLoading || usernameStatus === 'checking' || usernameStatus === 'taken' || usernameStatus === 'invalid'}
              className="mt-2 w-full flex justify-center items-center py-3.5 px-4 rounded-xl text-sm font-semibold text-white bg-zinc-700 hover:bg-zinc-500 focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-zinc-500 transition-all duration-200 cursor-pointer shadow-lg disabled:opacity-50 disabled:cursor-not-allowed hover:shadow-zinc-900/10 active:scale-[0.99]"
            >
              {loading ? (
                <>
                  <Loader2 className="animate-spin -ml-1 mr-2 h-4 w-4" />
                  Creating Account...
                </>
              ) : (
                <>
                  <Sparkles className="-ml-1 mr-2 h-4 w-4" />
                  Sign Up
                </>
              )}
            </button>

            <div className="relative flex items-center justify-center">
              <div className="absolute inset-x-0 h-px bg-white/10" />
              <span className="relative bg-neutral-950/80 px-3 text-[11px] font-semibold uppercase tracking-wider text-zinc-500">
                or
              </span>
            </div>

            <button
              type="button"
              onClick={handleGoogleSignIn}
              disabled={loading || googleLoading}
              className="w-full flex justify-center items-center gap-3 py-3.5 px-4 rounded-xl text-sm font-semibold text-zinc-200 bg-neutral-800/90 border border-white/10 hover:bg-neutral-700/90 focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-zinc-500 transition-all duration-200 cursor-pointer shadow-lg disabled:opacity-50 disabled:cursor-not-allowed active:scale-[0.99]"
            >
              {googleLoading ? (
                <>
                  <Loader2 className="animate-spin h-4 w-4" />
                  Opening Google...
                </>
              ) : (
                <>
                  <svg className="h-4.5 w-4.5" viewBox="0 0 24 24" aria-hidden="true">
                    <path
                      fill="#4285F4"
                      d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
                    />
                    <path
                      fill="#34A853"
                      d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
                    />
                    <path
                      fill="#FBBC05"
                      d="M5.84 14.1c-.22-.66-.35-1.36-.35-2.1s.13-1.44.35-2.1V7.06H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.94l2.85-2.22.81-.62z"
                    />
                    <path
                      fill="#EA4335"
                      d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.06l3.66 2.84c.87-2.6 3.3-4.52 6.16-4.52z"
                    />
                  </svg>
                  Continue with Google
                </>
              )}
            </button>

            <div className="text-center text-xs text-zinc-500 mt-4">
              Already have an account?{' '}
              <Link to="/login" className="font-semibold text-zinc-300 hover:text-zinc-200 hover:underline transition-all">
                Log In
              </Link>
            </div>
          </form>
        )}
      </div>
    </div>
  );
};
