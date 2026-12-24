import React, { useEffect, useRef, useState } from 'react';
import { Link, NavLink, useNavigate } from 'react-router-dom';
import {
  Calendar,
  QrCode,
  ShieldCheck,
  ChevronDown,
  Layers,
  Sparkles,
  LogOut,
  UserCircle,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { fetchCheckInAssignments } from '../../services/staffService';

interface NavbarProps {
  openCreateModal?: () => void;
}

const desktopLink = ({ isActive }: { isActive: boolean }) =>
  `px-3 py-1.5 text-xs font-medium rounded-lg transition-colors flex items-center gap-1.5 ${
    isActive
      ? 'text-white bg-slate-800 border border-slate-700'
      : 'text-slate-400 hover:text-slate-200 hover:bg-slate-900'
  }`;

const mobileLink = ({ isActive }: { isActive: boolean }) =>
  `px-3 py-1 text-xs font-medium rounded ${isActive ? 'text-emerald-400 bg-slate-900' : 'text-slate-400'}`;

export const Navbar: React.FC<NavbarProps> = ({ openCreateModal }) => {
  const { currentUser, currentOrg, loading, logout } = useAuth();
  const navigate = useNavigate();
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  const isOrganizer = currentUser?.role === 'ORGANIZER' || currentUser?.role === 'ADMIN';

  // Volunteers get a Check-in link once an organizer has assigned them to an event.
  const [isStaff, setIsStaff] = useState(false);
  const userId = currentUser?.id;
  useEffect(() => {
    setIsStaff(false);
    if (!userId) return;
    let cancelled = false;
    fetchCheckInAssignments(userId)
      .then((assignments) => !cancelled && setIsStaff(assignments.length > 0))
      .catch((err) => console.error('Could not load staff assignments:', err));
    return () => {
      cancelled = true;
    };
  }, [userId]);

  // Close the account menu on outside click.
  useEffect(() => {
    if (!menuOpen) return;
    const onClick = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) setMenuOpen(false);
    };
    document.addEventListener('mousedown', onClick);
    return () => document.removeEventListener('mousedown', onClick);
  }, [menuOpen]);

  const handleLogout = async () => {
    setMenuOpen(false);
    await logout();
    navigate('/events');
  };

  return (
    <header className="sticky top-0 z-40 w-full border-b border-slate-800 bg-slate-950/90 backdrop-blur-md">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="flex items-center justify-between h-16 gap-4">
          {/* Logo & Brand */}
          <div className="flex items-center gap-6">
            <Link to="/events" className="flex items-center gap-2.5 text-left group">
              <div className="w-9 h-9 rounded-lg bg-emerald-500/10 border border-emerald-500/30 flex items-center justify-center text-emerald-400 group-hover:border-emerald-500/60 transition-colors">
                <Layers className="w-5 h-5" />
              </div>
              <div>
                <div className="flex items-center gap-1.5">
                  <span className="font-bold text-base tracking-tight text-white">EasyBook</span>
                  <span className="px-1.5 py-0.2 text-[10px] font-semibold text-emerald-400 bg-emerald-950/70 border border-emerald-800/60 rounded">
                    OPS
                  </span>
                </div>
                <p className="text-[10px] text-slate-400 -mt-0.5 tracking-wide uppercase font-mono">
                  Commission-Free
                </p>
              </div>
            </Link>

            {/* Desktop Navigation Links */}
            <nav className="hidden md:flex items-center gap-1">
              <NavLink to="/events" className={desktopLink}>
                <Calendar className="w-3.5 h-3.5" />
                Explore Events
              </NavLink>
              {currentUser && (
                <NavLink to="/passes" className={desktopLink}>
                  <QrCode className="w-3.5 h-3.5" />
                  My Passes & QR
                </NavLink>
              )}
              {isStaff && (
                <NavLink to="/check-in" className={desktopLink}>
                  <QrCode className="w-3.5 h-3.5 text-emerald-400" />
                  Check-in
                </NavLink>
              )}
              {isOrganizer && (
                <NavLink to="/organizer" className={desktopLink}>
                  <Layers className="w-3.5 h-3.5 text-emerald-400" />
                  Organizer Workspace
                </NavLink>
              )}
              <NavLink to="/verify" className={desktopLink}>
                <ShieldCheck className="w-3.5 h-3.5 text-emerald-400" />
                Verify Certificate
              </NavLink>
            </nav>
          </div>

          {/* Right side: account */}
          <div className="flex items-center gap-3">
            {isOrganizer && openCreateModal && (
              <button
                onClick={openCreateModal}
                className="hidden sm:flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-950 bg-emerald-400 hover:bg-emerald-300 rounded-lg transition-colors shadow-xs"
              >
                <Sparkles className="w-3.5 h-3.5" />
                Create Event
              </button>
            )}

            {loading ? (
              <div className="w-24 h-8 rounded-lg bg-slate-900 animate-pulse" aria-hidden />
            ) : currentUser ? (
              <div className="relative" ref={menuRef}>
                <button
                  onClick={() => setMenuOpen((o) => !o)}
                  aria-haspopup="menu"
                  aria-expanded={menuOpen}
                  className="flex items-center gap-2 px-2.5 py-1.5 text-xs font-medium text-slate-300 bg-slate-900 border border-slate-800 hover:border-slate-700 rounded-lg transition-colors"
                >
                  <UserCircle className="w-4 h-4 text-emerald-400" />
                  <span className="hidden sm:inline max-w-[10rem] truncate text-white font-semibold">
                    {currentUser.name}
                  </span>
                  <ChevronDown className="w-3.5 h-3.5 text-slate-500" />
                </button>

                {menuOpen && (
                  <div role="menu" className="absolute right-0 mt-2 w-64 p-2 bg-slate-900 border border-slate-800 rounded-xl shadow-2xl z-50 text-xs">
                    <div className="px-2 py-1.5 border-b border-slate-800 mb-1">
                      <p className="text-slate-200 font-medium text-xs truncate">{currentUser.name}</p>
                      <p className="text-[11px] text-slate-500 truncate">{currentUser.email}</p>
                      <p className="mt-1 text-[10px] uppercase font-mono tracking-wider text-emerald-400">
                        {currentUser.role}
                        {currentOrg ? ` · ${currentOrg.name}` : ''}
                      </p>
                    </div>
                    <Link
                      to="/profile"
                      role="menuitem"
                      onClick={() => setMenuOpen(false)}
                      className="w-full flex items-center gap-2 p-2 rounded-lg text-slate-300 hover:bg-slate-800"
                    >
                      <UserCircle className="w-3.5 h-3.5" />
                      Profile
                    </Link>
                    <button
                      role="menuitem"
                      onClick={handleLogout}
                      className="w-full flex items-center gap-2 p-2 rounded-lg text-left text-slate-300 hover:bg-slate-800"
                    >
                      <LogOut className="w-3.5 h-3.5" />
                      Sign out
                    </button>
                  </div>
                )}
              </div>
            ) : (
              <div className="flex items-center gap-2">
                <Link to="/login" className="px-3 py-1.5 text-xs font-medium text-slate-300 hover:text-white rounded-lg">
                  Sign in
                </Link>
                <Link
                  to="/register"
                  className="px-3 py-1.5 text-xs font-semibold text-slate-950 bg-emerald-400 hover:bg-emerald-300 rounded-lg"
                >
                  Register
                </Link>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Mobile navigation tab bar */}
      <div className="flex md:hidden border-t border-slate-800/80 px-2 py-1.5 justify-around bg-slate-950">
        <NavLink to="/events" className={mobileLink}>Explore</NavLink>
        {currentUser && <NavLink to="/passes" className={mobileLink}>My Passes</NavLink>}
        {isStaff && <NavLink to="/check-in" className={mobileLink}>Check-in</NavLink>}
        {isOrganizer && <NavLink to="/organizer" className={mobileLink}>Workspace</NavLink>}
        <NavLink to="/verify" className={mobileLink}>Verify</NavLink>
      </div>
    </header>
  );
};
