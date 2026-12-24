import React, { useEffect, useRef, useState } from 'react';
import { Link, NavLink, useNavigate } from 'react-router-dom';
import { Award, CalendarDays, ChevronDown, LayoutList, LogOut, Plus, QrCode, UserCircle } from 'lucide-react';
import { MascotFace } from '../mascot/Mascot';
import { useAuth } from '../../context/AuthContext';

interface NavbarProps {
  openCreateModal?: () => void;
}

const desktopLink = ({ isActive }: { isActive: boolean }) =>
  `px-4 min-h-10 flex items-center rounded-full font-medium transition-colors ${
    isActive ? 'bg-ink text-white' : 'text-ink hover:bg-ink/10'
  }`;

const tabLink = ({ isActive }: { isActive: boolean }) =>
  `flex-1 flex flex-col items-center gap-1 pt-2.5 pb-2 text-[13px] leading-none ${
    isActive ? 'text-brand font-semibold' : 'text-soft font-medium'
  }`;

export const Navbar: React.FC<NavbarProps> = ({ openCreateModal }) => {
  const { currentUser, currentOrg, loading, logout } = useAuth();
  const navigate = useNavigate();
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  const isOrganizer = currentUser?.role === 'ORGANIZER' || currentUser?.role === 'ADMIN';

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
      <header className="sticky top-0 z-40 w-full bg-sun">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-3">
          <div className="flex items-center gap-6">
            <Link to="/events" className="flex items-center gap-2">
              <MascotFace className="h-10 w-auto" />
              <span className="font-display font-extrabold text-[26px] leading-none pt-1">EasyBook</span>
            </Link>

            <nav className="hidden md:flex items-center gap-1" aria-label="Main">
              <NavLink to="/events" className={desktopLink}>Events</NavLink>
              {currentUser && <NavLink to="/passes" className={desktopLink}>My passes</NavLink>}
              {isOrganizer && <NavLink to="/organizer" className={desktopLink}>Organize</NavLink>}
              <NavLink to="/verify" className={desktopLink}>Certificates</NavLink>
            </nav>
          </div>

          <div className="flex items-center gap-2">
            {isOrganizer && openCreateModal && (
              <button onClick={openCreateModal} className="btn btn-primary hidden sm:inline-flex">
                <Plus className="w-4 h-4" strokeWidth={3} />
                New event
              </button>
            )}

            {loading ? (
              <div className="w-20 h-10 rounded-full bg-ink/10" aria-hidden />
            ) : currentUser ? (
              <div className="relative" ref={menuRef}>
                <button
                  onClick={() => setMenuOpen((o) => !o)}
                  aria-haspopup="menu"
                  aria-expanded={menuOpen}
                  aria-label={`Account: ${currentUser.name}`}
                  className="flex items-center gap-1.5 min-h-11 pl-1.5 pr-2.5 rounded-full hover:bg-ink/10 transition-colors"
                >
                  <span className="w-9 h-9 rounded-full bg-white flex items-center justify-center font-display font-bold text-lg leading-none pt-0.5">
                    {currentUser.name.charAt(0).toUpperCase()}
                  </span>
                  <span className="hidden sm:inline max-w-[10rem] truncate font-medium">{currentUser.name}</span>
                  <ChevronDown className="w-4 h-4" />
                </button>

                {menuOpen && (
                  <div role="menu" className="absolute right-0 mt-2 w-64 p-2 bg-white border-2 border-ink rounded-2xl z-50">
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
        className="md:hidden fixed bottom-0 inset-x-0 z-40 flex bg-white border-t-2 border-line pb-[env(safe-area-inset-bottom)]"
      >
        <NavLink to="/events" className={tabLink}><CalendarDays className="w-6 h-6" />Events</NavLink>
        {currentUser && <NavLink to="/passes" className={tabLink}><QrCode className="w-6 h-6" />My passes</NavLink>}
        {isOrganizer && <NavLink to="/organizer" className={tabLink}><LayoutList className="w-6 h-6" />Organize</NavLink>}
        <NavLink to="/verify" className={tabLink}><Award className="w-6 h-6" />Certificates</NavLink>
      </nav>
    </>
  );
};
