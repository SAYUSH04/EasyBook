import React, { useEffect, useRef, useState } from 'react';
import { Link, NavLink, useNavigate } from 'react-router-dom';
import { Award, CalendarDays, ChevronDown, LayoutList, LogOut, Plus, QrCode, ScanLine, UserCircle } from 'lucide-react';
import logo from '../../assets/mascot/logo.webp';
import { useAuth } from '../../context/AuthContext';
import { fetchCheckInAssignments } from '../../services/staffService';

interface NavbarProps {
  openCreateModal?: () => void;
}

const desktopLink = ({ isActive }: { isActive: boolean }) =>
  `h-14 px-3 flex items-center whitespace-nowrap border-b-2 -mb-px transition-colors ${
    isActive ? 'border-brand text-ink font-semibold' : 'border-transparent text-soft hover:text-ink'
  }`;

const tabLink = ({ isActive }: { isActive: boolean }) =>
  `flex-1 flex flex-col items-center gap-1 pt-2 pb-1.5 text-xs leading-none transition-colors active:bg-wash ${
    isActive ? 'text-brand font-semibold' : 'text-soft'
  }`;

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
    <>
      <header className="sticky top-0 z-40 w-full bg-white border-b border-line">
        <div className="max-w-4xl mx-auto px-4 sm:px-6 h-14 flex items-center justify-between gap-3">
          <div className="flex items-center gap-6">
            <Link to="/events" className="flex items-center gap-2">
              <img src={logo} alt="" width={32} height={32} className="w-8 h-8" />
              <span className="font-semibold text-lg leading-none">EasyBook</span>
            </Link>

            <nav className="hidden md:flex items-center gap-1" aria-label="Main">
              <NavLink to="/events" className={desktopLink}>Events</NavLink>
              {currentUser && <NavLink to="/passes" className={desktopLink}>My passes</NavLink>}
              {isStaff && <NavLink to="/check-in" className={desktopLink}>Check-in</NavLink>}
              {isOrganizer && <NavLink to="/organizer" className={desktopLink}>Organize</NavLink>}
              <NavLink to="/verify" className={desktopLink}>Certificates</NavLink>
            </nav>
          </div>

          <div className="flex items-center gap-2">
            {isOrganizer && openCreateModal && (
              <button onClick={openCreateModal} className="btn btn-primary hidden sm:inline-flex">
                <Plus className="w-4 h-4" />
                New event
              </button>
            )}

            {loading ? (
              <div className="w-20 h-10 rounded-full bg-tint" aria-hidden />
            ) : currentUser ? (
              <div className="relative" ref={menuRef}>
                <button
                  onClick={() => setMenuOpen((o) => !o)}
                  aria-haspopup="menu"
                  aria-expanded={menuOpen}
                  aria-label={`Account: ${currentUser.name}`}
                  className="flex items-center gap-1.5 min-h-11 pl-1.5 pr-2.5 rounded-full hover:bg-tint transition-colors"
                >
                  <span className="w-8 h-8 rounded-full bg-brand-soft text-brand-deep flex items-center justify-center font-semibold leading-none">
                    {currentUser.name.charAt(0).toUpperCase()}
                  </span>
                  <span className="hidden sm:inline max-w-[10rem] truncate font-medium">{currentUser.name}</span>
                  <ChevronDown className="w-4 h-4" />
                </button>

                {menuOpen && (
                  <div role="menu" className="absolute right-0 mt-2 w-64 p-2 bg-white border border-line rounded-xl shadow-lg shadow-ink/10 backdrop-in z-50">
                    <div className="px-3 pt-1.5 pb-2.5 mb-1 border-b border-line">
                      <p className="font-semibold truncate">{currentUser.name}</p>
                      <p className="text-sm text-soft truncate">{currentUser.email}</p>
                      <p className="text-sm text-soft truncate">
                        {currentUser.role.charAt(0) + currentUser.role.slice(1).toLowerCase()}
                        {currentOrg ? `, ${currentOrg.name}` : ''}
                      </p>
                    </div>
                    <Link
                      to="/profile"
                      role="menuitem"
                      onClick={() => setMenuOpen(false)}
                      className="w-full min-h-11 flex items-center gap-2.5 px-3 rounded-xl hover:bg-tint"
                    >
                      <UserCircle className="w-5 h-5" />
                      Profile
                    </Link>
                    <button
                      role="menuitem"
                      onClick={handleLogout}
                      className="w-full min-h-11 flex items-center gap-2.5 px-3 rounded-xl text-left hover:bg-tint"
                    >
                      <LogOut className="w-5 h-5" />
                      Sign out
                    </button>
                  </div>
                )}
              </div>
            ) : (
              <>
                <Link to="/login" className="px-3 min-h-11 flex items-center font-medium">Sign in</Link>
                <Link to="/register" className="btn btn-primary">Join</Link>
              </>
            )}
          </div>
        </div>
      </header>

      {/* Phones get their tabs at the thumb */}
      <nav
        aria-label="Main"
        className="md:hidden fixed bottom-0 inset-x-0 z-40 flex bg-white border-t border-line pb-[env(safe-area-inset-bottom)]"
      >
        <NavLink to="/events" className={tabLink}><CalendarDays className="w-6 h-6" />Events</NavLink>
        {currentUser && <NavLink to="/passes" className={tabLink}><QrCode className="w-6 h-6" />My passes</NavLink>}
        {isStaff && <NavLink to="/check-in" className={tabLink}><ScanLine className="w-6 h-6" />Check-in</NavLink>}
        {isOrganizer && <NavLink to="/organizer" className={tabLink}><LayoutList className="w-6 h-6" />Organize</NavLink>}
        <NavLink to="/verify" className={tabLink}><Award className="w-6 h-6" />Certificates</NavLink>
      </nav>
    </>
  );
};
