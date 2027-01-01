import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  ArrowLeft,
  BookOpen,
  Check,
  Database,
  Edit3,
  Gamepad2,
  Globe,
  Lock,
  Pause,
  Play,
  RefreshCw,
  Search,
  Shield,
  ShieldAlert,
  ShieldOff,
  Trash2,
  Users,
  Wifi,
  X,
} from 'lucide-react';
import {
  deleteAdminUserAccount,
  getCurrentUserIdToken,
  getFirebaseProjectInfo,
  grantAdminRole,
  listAllAdminUserAccounts,
  revokeAdminRole,
  updateAdminUserDisplayName,
  type AdminUserAccountRow,
  type UserRoleStatus,
} from '../../services/firebase';
import { fetchAdminActivePlayers } from '../../services/multiplayerClient';
import type {
  ActivePlayerEntry,
  ActivePlayerMode,
  ActivePlayersSnapshot,
} from '../../engine/multiplayerTypes';

interface AdminDashboardPageProps {
  currentUser: { uid: string; email: string | null };
  roleStatus: UserRoleStatus;
  onBackHome: () => void;
  onOpenModelManager: () => void;
}

type RoleFilter = 'all' | 'super_admin' | 'admin' | 'user';
type ActiveModeFilter = 'all' | 'playing' | 'local' | 'tutorial' | 'online' | 'menu';

function formatDateShort(iso: string): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
}

function formatElapsedDuration(ms: number): string {
  const totalSec = Math.max(0, Math.floor(ms / 1000));
  if (totalSec < 60) return `${totalSec}s`;
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  if (mins < 60) return `${mins}m ${String(secs).padStart(2, '0')}s`;
  const hrs = Math.floor(mins / 60);
  const remMins = mins % 60;
  return `${hrs}h ${String(remMins).padStart(2, '0')}m`;
}

function formatRelativeAgo(ms: number): string {
  const sec = Math.max(0, Math.floor(ms / 1000));
  if (sec <= 2) return 'Just now';
  if (sec < 60) return `${sec}s ago`;
  const mins = Math.floor(sec / 60);
  return `${mins}m ago`;
}

function getModeDisplayMeta(mode: ActivePlayerMode): {
  label: string;
  badgeClass: string;
} {
  switch (mode) {
    case 'online':
      return {
        label: 'ONLINE',
        badgeClass: 'border-[#166534] bg-[#dcfce7] text-[#14532d]',
      };
    case 'local':
      return {
        label: 'LOCAL',
        badgeClass: 'border-[#92400e] bg-[#fef3c7] text-[#78350f]',
      };
    case 'tutorial':
      return {
        label: 'TUTORIAL',
        badgeClass: 'border-[#1e3a8a] bg-[#dbeafe] text-[#1e3a8a]',
      };
    case 'admin':
      return {
        label: 'ADMIN',
        badgeClass: 'border-[#14100c] bg-[#efe0c2] text-[#14100c]',
      };
    case 'home':
    default:
      return {
        label: 'HOME',
        badgeClass: 'border-[#8b7257] bg-[#f4ebd6] text-[#5e4730]',
      };
  }
}

export const AdminDashboardPage: React.FC<AdminDashboardPageProps> = ({
  currentUser,
  roleStatus,
  onBackHome,
  onOpenModelManager,
}) => {
  const [users, setUsers] = useState<AdminUserAccountRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyUid, setBusyUid] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [roleFilter, setRoleFilter] = useState<RoleFilter>('all');
  const [editingUid, setEditingUid] = useState<string | null>(null);
  const [editNameDraft, setEditNameDraft] = useState('');
  const [confirmDeleteUid, setConfirmDeleteUid] = useState<string | null>(null);

  const [activeSnapshot, setActiveSnapshot] = useState<ActivePlayersSnapshot | null>(null);
  const [activeLoading, setActiveLoading] = useState(true);
  const [activeRefreshing, setActiveRefreshing] = useState(false);
  const [activeError, setActiveError] = useState<string | null>(null);
  const [activeModeFilter, setActiveModeFilter] = useState<ActiveModeFilter>('all');
  const [activeSearchQuery, setActiveSearchQuery] = useState('');
  const [liveAutoRefresh, setLiveAutoRefresh] = useState(true);

  const projectInfo = useMemo(() => getFirebaseProjectInfo(), []);
  const currentHost = typeof window !== 'undefined' ? window.location.hostname : '';

  const loadActivePlayers = useCallback(async (isInitial = false) => {
    if (isInitial) {
      setActiveLoading(true);
    } else {
      setActiveRefreshing(true);
    }
    try {
      let token = await getCurrentUserIdToken(false);
      if (!token) {
        throw new Error('Sign-in session unavailable. Refresh or sign in again.');
      }
      try {
        const snap = await fetchAdminActivePlayers(token);
        setActiveSnapshot(snap);
        setActiveError(null);
      } catch (firstErr) {
        // Retry once with refreshed ID token in case token just expired
        const freshToken = await getCurrentUserIdToken(true);
        if (freshToken && freshToken !== token) {
          const snap = await fetchAdminActivePlayers(freshToken);
          setActiveSnapshot(snap);
          setActiveError(null);
        } else {
          throw firstErr;
        }
      }
    } catch (err) {
      setActiveError(err instanceof Error ? err.message : 'Could not load active players.');
    } finally {
      setActiveLoading(false);
      setActiveRefreshing(false);
    }
  }, []);

  useEffect(() => {
    void loadActivePlayers(true);
  }, [loadActivePlayers]);

  useEffect(() => {
    if (!liveAutoRefresh) return;
    const timer = window.setInterval(() => {
      void loadActivePlayers(false);
    }, 5000);
    return () => window.clearInterval(timer);
  }, [liveAutoRefresh, loadActivePlayers]);

  const loadAccounts = useCallback(async () => {
    setLoading(true);
    try {
      const list = await listAllAdminUserAccounts();
      setUsers(list);
    } catch (err) {
      setNotice({
        kind: 'err',
        text: err instanceof Error ? err.message : 'Failed to load user accounts.',
      });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadAccounts();
  }, [loadAccounts]);

  const handleToggleAdmin = async (row: AdminUserAccountRow) => {
    if (row.isSuperAdmin) return;
    setBusyUid(row.uid);
    setNotice(null);
    try {
      if (row.isAdmin) {
        await revokeAdminRole({ uid: row.uid, email: row.email });
        setNotice({ kind: 'ok', text: `Revoked admin role for ${row.email}.` });
      } else {
        await grantAdminRole({ uid: row.uid, email: row.email });
        setNotice({
          kind: 'ok',
          text: `Granted admin access to ${row.email}.`,
        });
      }
      await loadAccounts();
    } catch (err) {
      setNotice({
        kind: 'err',
        text: err instanceof Error ? err.message : 'Could not update role.',
      });
    } finally {
      setBusyUid(null);
    }
  };

  const handleSaveDisplayName = async (row: AdminUserAccountRow) => {
    setBusyUid(row.uid);
    setNotice(null);
    try {
      await updateAdminUserDisplayName({ uid: row.uid, email: row.email }, editNameDraft);
      setEditingUid(null);
      setNotice({ kind: 'ok', text: `Updated display name for ${row.email}.` });
      await loadAccounts();
    } catch (err) {
      setNotice({
        kind: 'err',
        text: err instanceof Error ? err.message : 'Could not update user.',
      });
    } finally {
      setBusyUid(null);
    }
  };

  const handleDeleteUser = async (row: AdminUserAccountRow) => {
    if (row.isSuperAdmin) return;
    setBusyUid(row.uid);
    setNotice(null);
    try {
      await deleteAdminUserAccount({ uid: row.uid, email: row.email });
      setConfirmDeleteUid(null);
      setNotice({ kind: 'ok', text: `Removed ${row.email} from the user directory.` });
      await loadAccounts();
    } catch (err) {
      setNotice({
        kind: 'err',
        text: err instanceof Error ? err.message : 'Could not delete user record.',
      });
    } finally {
      setBusyUid(null);
    }
  };

  const filteredActivePlayers = useMemo<ActivePlayerEntry[]>(() => {
    const list = activeSnapshot?.players ?? [];
    const q = activeSearchQuery.trim().toLowerCase();
    return list.filter((p) => {
      if (activeModeFilter === 'playing') {
        if (p.mode !== 'local' && p.mode !== 'tutorial' && p.mode !== 'online') return false;
      } else if (activeModeFilter === 'menu') {
        if (p.mode !== 'home' && p.mode !== 'admin') return false;
      } else if (activeModeFilter !== 'all' && p.mode !== activeModeFilter) {
        return false;
      }
      if (!q) return true;
      return (
        p.nickname.toLowerCase().includes(q) ||
        (p.email ?? '').toLowerCase().includes(q) ||
        p.detail.toLowerCase().includes(q) ||
        (p.roomCode ?? '').toLowerCase().includes(q) ||
        (p.opponentNickname ?? '').toLowerCase().includes(q)
      );
    });
  }, [activeSnapshot, activeModeFilter, activeSearchQuery]);

  const filteredUsers = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return users.filter((u) => {
      if (roleFilter !== 'all' && u.role !== roleFilter) return false;
      if (!q) return true;
      return (
        u.email.toLowerCase().includes(q) ||
        u.displayName.toLowerCase().includes(q) ||
        u.nickname.toLowerCase().includes(q) ||
        u.uid.toLowerCase().includes(q)
      );
    });
  }, [users, searchQuery, roleFilter]);

  const superCount = users.filter((u) => u.isSuperAdmin).length;
  const adminCount = users.filter((u) => u.isAdmin).length;
  const activeCounts = activeSnapshot?.counts ?? {
    total: 0,
    playing: 0,
    local: 0,
    tutorial: 0,
    online: 0,
    menu: 0,
  };
  const snapshotNow = activeSnapshot?.generatedAt ?? Date.now();

  return (
    <div className="min-h-[100dvh] w-full bg-[#14100c] text-[#1f150d] flex flex-col">
      {/* Header */}
      <header className="w-full border-b-[3px] border-[#8b7257] bg-[#201710] text-[#f3e8d6] px-3 sm:px-5 py-2.5 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2.5 min-w-0">
          <button
            type="button"
            onClick={onBackHome}
            aria-label="Back to home"
            className="font-px text-[8px] px-2.5 py-2 border-[3px] border-[#8b7257] bg-[#2a1f15] hover:bg-[#38291c] text-[#f3e8d6] pixel-shadow-sm inline-flex items-center gap-1.5 cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5 text-[#f4d18b]" />
            <span>Back</span>
          </button>
          <div className="min-w-0">
            <h1 className="font-px text-[11px] sm:text-[14px] text-[#f4d18b] leading-none truncate">
              ADMIN CONSOLE
            </h1>
            <p className="text-[13px] text-[#cbb89d] leading-none mt-1 truncate">
              Active players ({currentHost || 'localhost'} · {projectInfo.projectId})
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <span className="hidden sm:inline-flex items-center gap-1 font-px text-[7px] px-2 py-1.5 border-[2px] border-[#c6984b] bg-[#2a1f15] text-[#f4d18b]">
            <Shield className="w-3 h-3" />
            {roleStatus.isSuperAdmin ? 'SUPER USER' : 'ADMIN'}
          </span>
          <button
            type="button"
            onClick={onOpenModelManager}
            className="font-px text-[8px] px-2.5 py-2 border-[3px] border-[#c6984b] bg-[#efe0c2] hover:bg-[#e5d2ab] text-[#14100c] pixel-shadow-sm inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
          >
            <Database className="w-3.5 h-3.5" />
            <span>Model Manager</span>
          </button>
        </div>
      </header>

      <main className="flex-1 w-full max-w-6xl mx-auto px-3 sm:px-5 py-4 space-y-4">
        {notice && (
          <div
            className={`border-[3px] px-3 py-2 flex items-center justify-between gap-2 pixel-shadow-sm ${
              notice.kind === 'ok'
                ? 'border-[#14100c] bg-[#efe0c2] text-[#14100c]'
                : 'border-[#7c2d12] bg-[#fee2e2] text-[#7c2d12]'
            }`}
          >
            <span className="text-[15px] font-semibold">{notice.text}</span>
            <button
              type="button"
              onClick={() => setNotice(null)}
              className="p-1 cursor-pointer"
              aria-label="Dismiss notice"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        {/* Quick Overview + Tools */}
        <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="border-[3px] border-[#8b7257] bg-[#fbf4e4] pixel-shadow-sm p-3.5 space-y-1">
            <div className="font-px text-[7px] text-[#6b533b] uppercase flex items-center gap-1.5">
              <Activity className="w-3 h-3 text-[#16a34a]" /> Playing Now
            </div>
            <div className="font-px text-[22px] text-[#14100c] tabular-nums">
              {activeLoading ? '—' : activeCounts.playing}
            </div>
            <div className="text-[12px] text-[#5e4730] tabular-nums">
              {activeCounts.local} local · {activeCounts.tutorial} tutorial · {activeCounts.online}{' '}
              online
            </div>
          </div>

          <div className="border-[3px] border-[#8b7257] bg-[#fbf4e4] pixel-shadow-sm p-3.5 space-y-1">
            <div className="font-px text-[7px] text-[#6b533b] uppercase flex items-center gap-1.5">
              <Wifi className="w-3 h-3 text-[#166534]" /> Online Rooms
            </div>
            <div className="font-px text-[22px] text-[#14100c] tabular-nums">
              {activeLoading ? '—' : (activeSnapshot?.roomsCount ?? 0)}
            </div>
            <div className="text-[12px] text-[#5e4730] tabular-nums">
              {activeSnapshot?.activeOnlineMatchesCount ?? 0} live duel(s) · {activeCounts.online}{' '}
              in online
            </div>
          </div>

          <div className="border-[3px] border-[#8b7257] bg-[#fbf4e4] pixel-shadow-sm p-3.5 space-y-1">
            <div className="font-px text-[7px] text-[#6b533b] uppercase">Total Accounts</div>
            <div className="font-px text-[22px] text-[#14100c] tabular-nums">{users.length}</div>
            <div className="text-[12px] text-[#5e4730] tabular-nums">
              {adminCount} admin(s) · {superCount} super user(s)
            </div>
          </div>

          <button
            type="button"
            onClick={onOpenModelManager}
            className="text-left border-[3px] border-[#14100c] bg-[#efe0c2] hover:bg-[#e5d2ab] pixel-shadow-sm p-3.5 space-y-1 cursor-pointer"
          >
            <div className="font-px text-[8px] text-[#14100c] flex items-center gap-1.5">
              <Database className="w-3.5 h-3.5" /> MODEL MANAGER
            </div>
            <p className="text-[13px] text-[#4f3a26] leading-snug">
              Import Symbol Workbench packs, activate MLP / SVM models &amp; register sigils.
            </p>
          </button>
        </section>

        {/* Live Active Players Monitor */}
        <section className="border-[3px] border-[#8b7257] bg-[#fbf4e4] pixel-shadow-sm p-3.5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <h2 className="font-px text-[10px] text-[#14100c] flex items-center gap-1.5">
                <Activity className="w-3.5 h-3.5 text-[#16a34a]" />
                <span>ACTIVE PLAYERS ({filteredActivePlayers.length})</span>
              </h2>
              <span className="text-[12px] text-[#5e4730] inline-flex items-center gap-1.5">
                <span
                  className={`inline-block w-2 h-2 rounded-full ${
                    liveAutoRefresh ? 'bg-[#16a34a]' : 'bg-[#8b7257]'
                  }`}
                />
                {liveAutoRefresh ? 'Live · 5s' : 'Paused'}
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="relative">
                <Search className="w-3.5 h-3.5 absolute left-2 top-1/2 -translate-y-1/2 text-[#6b533b]" />
                <input
                  type="text"
                  value={activeSearchQuery}
                  onChange={(e) => setActiveSearchQuery(e.target.value)}
                  placeholder="Search player, room, beat…"
                  className="pl-7 pr-2 py-1 border-[2px] border-[#8b7257] bg-white text-[13px] text-[#14100c]"
                />
              </div>
              <button
                type="button"
                onClick={() => setLiveAutoRefresh((prev) => !prev)}
                className="font-px text-[7px] px-2.5 py-1.5 border-[2px] border-[#8b7257] bg-[#f4ebd6] hover:bg-[#efe0c2] inline-flex items-center gap-1 cursor-pointer whitespace-nowrap shrink-0"
              >
                {liveAutoRefresh ? (
                  <>
                    <Pause className="w-3 h-3" />
                    <span>Pause</span>
                  </>
                ) : (
                  <>
                    <Play className="w-3 h-3" />
                    <span>Resume</span>
                  </>
                )}
              </button>
              <button
                type="button"
                onClick={() => void loadActivePlayers(false)}
                disabled={activeRefreshing}
                className="font-px text-[7px] px-2.5 py-1.5 border-[2px] border-[#8b7257] bg-[#efe0c2] hover:bg-[#e5d2ab] inline-flex items-center gap-1 cursor-pointer disabled:opacity-60 whitespace-nowrap shrink-0"
              >
                <RefreshCw className={`w-3 h-3 ${activeRefreshing ? 'animate-spin' : ''}`} />
                <span>Refresh</span>
              </button>
            </div>
          </div>

          {/* Mode Filter Tabs */}
          <div className="flex flex-wrap items-center gap-1.5" role="tablist" aria-label="Filter active players by mode">
            {(
              [
                { id: 'all', label: 'All', count: activeCounts.total, Icon: Users },
                { id: 'playing', label: 'Playing', count: activeCounts.playing, Icon: Activity },
                { id: 'local', label: 'Local', count: activeCounts.local, Icon: Gamepad2 },
                { id: 'tutorial', label: 'Tutorial', count: activeCounts.tutorial, Icon: BookOpen },
                { id: 'online', label: 'Online', count: activeCounts.online, Icon: Globe },
                { id: 'menu', label: 'Home / Admin', count: activeCounts.menu, Icon: Shield },
              ] as const
            ).map(({ id, label, count, Icon }) => {
              const selected = activeModeFilter === id;
              return (
                <button
                  key={id}
                  type="button"
                  role="tab"
                  aria-selected={selected}
                  onClick={() => setActiveModeFilter(id)}
                  className={`font-px text-[7px] px-2.5 py-1.5 border-[2px] inline-flex items-center gap-1.5 cursor-pointer transition-colors ${
                    selected
                      ? 'border-[#14100c] bg-[#14100c] text-[#f4d18b]'
                      : 'border-[#8b7257] bg-[#f4ebd6] hover:bg-[#efe0c2] text-[#4f3a26]'
                  }`}
                >
                  <Icon className="w-3 h-3" />
                  <span>{label}</span>
                  <span className="tabular-nums opacity-90">({count})</span>
                </button>
              );
            })}
          </div>

          {activeError && (
            <div className="border-[2px] border-[#7c2d12] bg-[#fee2e2] text-[#7c2d12] px-3 py-2 flex items-center justify-between gap-2 text-[13px]">
              <span>{activeError}</span>
              <button
                type="button"
                onClick={() => void loadActivePlayers(false)}
                className="font-px text-[7px] px-2 py-1 border border-[#7c2d12] bg-white cursor-pointer shrink-0"
              >
                Retry
              </button>
            </div>
          )}

          {activeLoading ? (
            <div className="border-[2px] border-[#8b7257] bg-[#fbf4e4] divide-y divide-[#d6c3a3]">
              {[0, 1, 2].map((idx) => (
                <div key={idx} className="h-[42px] px-3 flex items-center justify-between animate-pulse">
                  <div className="h-3 w-40 bg-[#e5d2ab]" />
                  <div className="h-3 w-20 bg-[#efe0c2]" />
                  <div className="h-3 w-52 bg-[#e5d2ab]" />
                  <div className="h-3 w-16 bg-[#efe0c2]" />
                </div>
              ))}
            </div>
          ) : filteredActivePlayers.length === 0 ? (
            <div className="border-[2px] border-dashed border-[#cbb89d] p-5 text-center space-y-2 text-[14px] text-[#6b533b]">
              <p>
                No active players match this filter right now. Players in Local Duel, Tutorial, or
                Online mode appear here automatically within a few seconds.
              </p>
              {activeModeFilter !== 'all' && (
                <button
                  type="button"
                  onClick={() => {
                    setActiveModeFilter('all');
                    setActiveSearchQuery('');
                  }}
                  className="font-px text-[7px] px-2.5 py-1.5 border-[2px] border-[#8b7257] bg-[#efe0c2] hover:bg-[#e5d2ab] text-[#14100c] cursor-pointer"
                >
                  Show All Sessions
                </button>
              )}
            </div>
          ) : (
            <div className="overflow-x-auto border-[2px] border-[#8b7257] bg-[#fbf4e4]">
              <table className="w-full text-left text-[13px]">
                <thead className="bg-[#efe0c2] border-b-[2px] border-[#8b7257] font-px text-[7px] text-[#4f3a26]">
                  <tr>
                    <th className="p-2.5">Player</th>
                    <th className="p-2.5">Mode</th>
                    <th className="p-2.5">Activity / Match</th>
                    <th className="p-2.5 text-right">Session Time</th>
                    <th className="p-2.5 text-right">Last Seen</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredActivePlayers.map((player) => {
                    const modeMeta = getModeDisplayMeta(player.mode);
                    const isSelf = player.uid !== null && player.uid === currentUser.uid;
                    return (
                      <tr
                        key={player.id}
                        className="border-b border-[#d6c3a3] last:border-b-0 hover:bg-[#f4ebd6]/70 align-middle"
                      >
                        <td className="p-2.5 min-w-[180px]">
                          <div className="font-bold text-[#14100c] flex items-center gap-1.5">
                            <span>{player.nickname}</span>
                            {isSelf && (
                              <span className="font-px text-[6px] px-1 py-0.5 bg-[#efe0c2] border border-[#8b7257] text-[#4f3a26]">
                                YOU
                              </span>
                            )}
                          </div>
                          <div className="text-[12px] text-[#5e4730]">
                            {player.email ? `${player.email} · Signed In` : 'Guest Player'}
                          </div>
                        </td>

                        <td className="p-2.5 whitespace-nowrap">
                          <span
                            className={`font-px text-[7px] px-2 py-1 border-[2px] inline-block ${modeMeta.badgeClass}`}
                          >
                            {modeMeta.label}
                          </span>
                        </td>

                        <td className="p-2.5 min-w-[240px] text-[#3a2a1c]">
                          <div className="leading-snug">{player.detail || 'Active'}</div>
                          {(player.roomCode || !player.connected) && (
                            <div className="text-[11px] text-[#6b533b] mt-0.5 flex flex-wrap items-center gap-2">
                              {player.roomCode && (
                                <span className="font-mono font-semibold">
                                  Room {player.roomCode}
                                  {player.isHost ? ' (Host)' : ''}
                                </span>
                              )}
                              {!player.connected && (
                                <span className="text-[#d97706] font-semibold">
                                  Reconnecting…
                                </span>
                              )}
                            </div>
                          )}
                        </td>

                        <td className="p-2.5 text-right whitespace-nowrap font-mono tabular-nums text-[#4f3a26]">
                          {formatElapsedDuration(snapshotNow - player.startedAt)}
                        </td>

                        <td className="p-2.5 text-right whitespace-nowrap tabular-nums text-[#6b533b]">
                          {formatRelativeAgo(snapshotNow - player.lastSeenAt)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>

        {/* Custom Claims Info Banner */}
        <section className="border-[3px] border-[#8b7257] bg-[#f4ebd6] p-3 flex items-start gap-2.5 text-[14px] text-[#4f3a26]">
          <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5 text-[#7c2d12]" />
          <div className="space-y-1 leading-snug">
            <strong className="text-[#14100c]">How Admin Roles Work:</strong>{' '}
            <code>zanealoid@gmail.com</code> and <code>aloidtech@gmail.com</code> are permanently
            locked as <strong>Super Users</strong> in backend Firestore rules and cannot be edited
            or deleted by anyone else. Granting admin here writes to Firestore{' '}
            <code>/admins</code> and takes effect immediately alongside any Firebase Auth{' '}
            <code>admin: true</code> custom claims. Server-side{' '}
            <code>setCustomUserClaims()</code> requires confirming whether your Firebase project is
            user-owned (vs Starter Tier).
          </div>
        </section>

        {/* User Accounts Table */}
        <section className="border-[3px] border-[#8b7257] bg-[#fbf4e4] pixel-shadow-sm p-3.5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-px text-[10px] text-[#14100c] flex items-center gap-1.5">
              <Users className="w-3.5 h-3.5" /> USER ACCOUNTS ({filteredUsers.length})
            </h2>
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative">
                <Search className="w-3.5 h-3.5 absolute left-2 top-1/2 -translate-y-1/2 text-[#6b533b]" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search email, name, UID…"
                  className="pl-7 pr-2 py-1 border-[2px] border-[#8b7257] bg-white text-[13px] text-[#14100c]"
                />
              </div>
              <select
                value={roleFilter}
                onChange={(e) => setRoleFilter(e.target.value as RoleFilter)}
                className="border-[2px] border-[#8b7257] bg-[#efe0c2] px-2 py-1 text-[13px] text-[#14100c]"
              >
                <option value="all">All Roles</option>
                <option value="super_admin">Super Users</option>
                <option value="admin">Admins</option>
                <option value="user">Users</option>
              </select>
              <button
                type="button"
                onClick={() => void loadAccounts()}
                disabled={loading}
                className="font-px text-[7px] px-2.5 py-1.5 border-[2px] border-[#8b7257] bg-[#efe0c2] hover:bg-[#e5d2ab] inline-flex items-center gap-1 cursor-pointer disabled:opacity-60"
              >
                <RefreshCw className={`w-3 h-3 ${loading ? 'animate-spin' : ''}`} />
                <span>Refresh</span>
              </button>
            </div>
          </div>

          {loading ? (
            <div className="p-6 text-center text-[15px] text-[#6b533b]">Loading user accounts…</div>
          ) : filteredUsers.length === 0 ? (
            <div className="border-[2px] border-dashed border-[#cbb89d] p-5 text-center text-[15px] text-[#6b533b]">
              No matching user accounts found. Users appear here automatically once they sign in with Google.
            </div>
          ) : (
            <div className="overflow-x-auto border-[2px] border-[#8b7257] bg-[#fbf4e4]">
              <table className="w-full text-left text-[13px]">
                <thead className="bg-[#efe0c2] border-b-[2px] border-[#8b7257] font-px text-[7px] text-[#4f3a26]">
                  <tr>
                    <th className="p-2.5">Account</th>
                    <th className="p-2.5">Role</th>
                    <th className="p-2.5">Record</th>
                    <th className="p-2.5">Last Seen</th>
                    <th className="p-2.5 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredUsers.map((row) => {
                    const isSelf = row.uid === currentUser.uid;
                    const canEdit = !row.isSuperAdmin || isSelf;
                    const canModifyRole = !row.isSuperAdmin;
                    const canDelete = !row.isSuperAdmin;
                    const isEditing = editingUid === row.uid;
                    const isBusy = busyUid === row.uid;

                    return (
                      <tr
                        key={row.uid}
                        className="border-b border-[#d6c3a3] last:border-b-0 align-middle"
                      >
                        <td className="p-2.5 min-w-[200px]">
                          {isEditing ? (
                            <div className="flex items-center gap-1.5">
                              <input
                                type="text"
                                value={editNameDraft}
                                onChange={(e) => setEditNameDraft(e.target.value)}
                                className="border-[2px] border-[#14100c] bg-white px-2 py-0.5 text-[13px]"
                              />
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => void handleSaveDisplayName(row)}
                                className="p-1 bg-[#14100c] text-[#f4d18b] cursor-pointer"
                                aria-label="Save name"
                              >
                                <Check className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => setEditingUid(null)}
                                className="p-1 border border-[#8b7257] bg-white cursor-pointer"
                                aria-label="Cancel edit"
                              >
                                <X className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          ) : (
                            <>
                              <div className="font-bold text-[#14100c] flex items-center gap-1.5">
                                <span>{row.displayName}</span>
                                {isSelf && (
                                  <span className="font-px text-[6px] px-1 py-0.5 bg-[#efe0c2] border border-[#8b7257] text-[#4f3a26]">
                                    YOU
                                  </span>
                                )}
                              </div>
                              <div className="text-[12px] text-[#5e4730]">{row.email}</div>
                              <div className="font-mono text-[10px] text-[#8b7257] truncate max-w-[220px]">
                                {row.uid}
                              </div>
                            </>
                          )}
                        </td>

                        <td className="p-2.5 whitespace-nowrap">
                          {row.isSuperAdmin ? (
                            <span className="font-px text-[7px] px-2 py-1 bg-[#14100c] text-[#f4d18b] inline-flex items-center gap-1">
                              <Lock className="w-3 h-3" /> SUPER USER
                            </span>
                          ) : row.isAdmin ? (
                            <span className="font-px text-[7px] px-2 py-1 border-[2px] border-[#14100c] bg-[#efe0c2] text-[#14100c] inline-flex items-center gap-1">
                              <Shield className="w-3 h-3" /> ADMIN
                            </span>
                          ) : (
                            <span className="font-px text-[7px] px-2 py-1 border border-[#8b7257] bg-white text-[#5e4730]">
                              USER
                            </span>
                          )}
                        </td>

                        <td className="p-2.5 text-[13px] tabular-nums whitespace-nowrap text-[#4f3a26]">
                          {row.wins}W · {row.losses}L ({row.matchesPlayed})
                        </td>

                        <td className="p-2.5 text-[12px] whitespace-nowrap text-[#6b533b]">
                          {formatDateShort(row.lastSeenAtIso || row.createdAtIso)}
                        </td>

                        <td className="p-2.5 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1.5">
                            {canModifyRole && (
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => void handleToggleAdmin(row)}
                                className={`font-px text-[7px] px-2 py-1.5 border-[2px] inline-flex items-center gap-1 cursor-pointer disabled:opacity-50 ${
                                  row.isAdmin
                                    ? 'border-[#7c2d12] bg-[#fee2e2] text-[#7c2d12] hover:bg-[#fecaca]'
                                    : 'border-[#14100c] bg-[#14100c] text-[#f4d18b] hover:bg-[#2a1f15]'
                                }`}
                              >
                                {row.isAdmin ? (
                                  <>
                                    <ShieldOff className="w-3 h-3" />
                                    <span>Revoke Admin</span>
                                  </>
                                ) : (
                                  <>
                                    <Shield className="w-3 h-3" />
                                    <span>Make Admin</span>
                                  </>
                                )}
                              </button>
                            )}

                            {canEdit && (
                              <button
                                type="button"
                                onClick={() => {
                                  setEditingUid(row.uid);
                                  setEditNameDraft(row.displayName);
                                }}
                                title={row.isSuperAdmin ? 'Edit your own display name' : 'Edit display name'}
                                aria-label="Edit user"
                                className="p-1.5 border-[2px] border-[#8b7257] bg-white hover:bg-[#efe0c2] cursor-pointer"
                              >
                                <Edit3 className="w-3.5 h-3.5" />
                              </button>
                            )}

                            {canDelete ? (
                              confirmDeleteUid === row.uid ? (
                                <div className="inline-flex items-center gap-1">
                                  <button
                                    type="button"
                                    disabled={isBusy}
                                    onClick={() => void handleDeleteUser(row)}
                                    className="font-px text-[7px] px-2 py-1.5 bg-[#7c2d12] text-white cursor-pointer"
                                  >
                                    CONFIRM
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setConfirmDeleteUid(null)}
                                    className="font-px text-[7px] px-2 py-1.5 border border-[#8b7257] bg-white cursor-pointer"
                                  >
                                    NO
                                  </button>
                                </div>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteUid(row.uid)}
                                  title="Delete account record"
                                  aria-label={`Delete ${row.email}`}
                                  className="p-1.5 border-[2px] border-[#8b7257] bg-white hover:bg-[#fee2e2] text-[#7c2d12] cursor-pointer"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              )
                            ) : (
                              <span
                                className="font-px text-[6px] px-1.5 py-1 border border-[#cbb89d] bg-[#efe0c2] text-[#6b533b] inline-flex items-center gap-1"
                                title="Super users cannot be deleted or edited by others"
                              >
                                <Lock className="w-2.5 h-2.5" /> PROTECTED
                              </span>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </main>
    </div>
  );
};
