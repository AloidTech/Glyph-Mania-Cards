import React, { useEffect, useState } from 'react';
import { ArrowLeft, Globe, KeyRound, Lock, LogIn, LogOut, RefreshCw, Shield, Users } from 'lucide-react';
import type {
  LobbySettings,
  PublicRoomListing,
  RoomMaxPlayers,
  RoomPrivacy,
} from '../engine/multiplayerTypes';
import type { StampAssistMode } from '../engine/types';
import { getTimeBracketStunMultiplier } from '../engine/sigilRegistry';
import type { PlayerProfile } from '../services/firebase';
import { fetchPublicRooms } from '../services/multiplayerClient';

interface OnlineHubScreenProps {
  nickname: string;
  signedInUser: { uid: string; email: string | null } | null;
  playerProfile: PlayerProfile | null;
  authBusy: boolean;
  initialJoinCode?: string;
  reconnectRoomCode?: string | null;
  busyAction: string | null;
  errorMessage: string | null;
  onChangeNickname: (next: string) => void;
  onGoogleSignIn: () => void;
  onGoogleSignOut: () => void;
  onCreateRoom: (settings: Partial<LobbySettings>) => void;
  onJoinRoom: (code: string) => void;
  onReconnectRoom?: () => void;
  onDismissReconnect?: () => void;
  onBackHome: () => void;
  onOpenAdmin?: () => void;
  onClearError: () => void;
}

const BRACKET_FILTERS: Array<'all' | 15 | 20 | 30 | 45 | 60> = ['all', 15, 20, 30, 45, 60];

export const OnlineHubScreen: React.FC<OnlineHubScreenProps> = ({
  nickname,
  signedInUser,
  playerProfile,
  authBusy,
  initialJoinCode = '',
  reconnectRoomCode = null,
  busyAction,
  errorMessage,
  onChangeNickname,
  onGoogleSignIn,
  onGoogleSignOut,
  onCreateRoom,
  onJoinRoom,
  onReconnectRoom,
  onDismissReconnect,
  onBackHome,
  onOpenAdmin,
  onClearError,
}) => {
  const [rooms, setRooms] = useState<PublicRoomListing[]>([]);
  const [loadingRooms, setLoadingRooms] = useState(false);
  const [bracketFilter, setBracketFilter] = useState<'all' | 15 | 20 | 30 | 45 | 60>('all');
  const [codeInput, setCodeInput] = useState(initialJoinCode.toUpperCase());
  const [hostPrivacy, setHostPrivacy] = useState<RoomPrivacy>('public');
  const [hostMaxPlayers, setHostMaxPlayers] = useState<RoomMaxPlayers>(2);
  const [hostCastTime, setHostCastTime] = useState<15 | 20 | 30 | 45 | 60>(30);
  const [hostCounterTime, setHostCounterTime] = useState<15 | 20 | 30 | 45>(20);
  const [hostHp, setHostHp] = useState<60 | 100 | 150>(150);
  const [hostStampMode, setHostStampMode] = useState<StampAssistMode>('stamp');
  const [nameDraft, setNameDraft] = useState(nickname);

  useEffect(() => {
    setNameDraft(nickname);
  }, [nickname]);

  useEffect(() => {
    if (initialJoinCode) {
      setCodeInput(initialJoinCode.toUpperCase().slice(0, 6));
    }
  }, [initialJoinCode]);

  const loadRooms = async () => {
    setLoadingRooms(true);
    try {
      const list = await fetchPublicRooms();
      setRooms(list);
    } catch {
      // Non-fatal
    } finally {
      setLoadingRooms(false);
    }
  };

  useEffect(() => {
    void loadRooms();
    const timer = window.setInterval(() => {
      void loadRooms();
    }, 5000);
    return () => window.clearInterval(timer);
  }, []);

  const filteredRooms =
    bracketFilter === 'all' ? rooms : rooms.filter((r) => r.castTimeSec === bracketFilter);

  const commitNickname = () => {
    const trimmed = nameDraft.trim();
    if (trimmed && trimmed !== nickname) {
      onChangeNickname(trimmed);
    } else {
      setNameDraft(nickname);
    }
  };

  return (
    <div className="min-h-[100dvh] w-full bg-[#14100c] text-[#1f150d] flex flex-col">
      {/* Header Bar */}
      <header className="w-full border-b-[3px] border-[#8b7257] bg-[#201710] text-[#f3e8d6] px-3 sm:px-5 py-2 sm:py-2.5 flex flex-col sm:flex-row sm:flex-wrap sm:items-center sm:justify-between gap-2 sm:gap-3">
        <div className="flex items-center justify-between sm:justify-start gap-2 min-w-0">
          <div className="flex items-center gap-2 min-w-0">
            <button
              type="button"
              onClick={onBackHome}
              aria-label="Back to home"
              title="Back to home"
              className="font-px text-[8px] px-2 sm:px-2.5 py-1.5 sm:py-2 border-[3px] border-[#8b7257] bg-[#2a1f15] hover:bg-[#38291c] text-[#f3e8d6] pixel-shadow-sm inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <ArrowLeft className="w-3.5 h-3.5 shrink-0 text-[#f4d18b]" />
              <span className="hidden sm:inline">Back</span>
            </button>
            <div className="min-w-0">
              <h1 className="font-px text-[11px] sm:text-[14px] text-[#f4d18b] leading-none truncate">
                ONLINE DUEL<span className="hidden sm:inline"> LOBBY</span>
              </h1>
              <p className="hidden sm:block text-[16px] text-[#cbb89d] leading-none mt-1">
                Host public or private matches, or jump into an open duel
              </p>
            </div>
          </div>

          {/* Mobile Sign-In / Status button pinned to Row 1 right */}
          <div className="sm:hidden shrink-0">
            {signedInUser ? (
              <button
                type="button"
                disabled={authBusy}
                onClick={onGoogleSignOut}
                title="Sign out"
                className="font-px text-[7.5px] px-2 py-1.5 border-[3px] border-[#c6984b] bg-[#efe0c2] hover:bg-[#e5cfac] text-[#14100c] inline-flex items-center gap-1 whitespace-nowrap cursor-pointer"
              >
                <LogOut className="w-3.5 h-3.5 shrink-0 text-[#14100c]" />
                <span>{playerProfile ? `${playerProfile.wins}W` : 'Out'}</span>
              </button>
            ) : (
              <button
                type="button"
                disabled={authBusy}
                onClick={onGoogleSignIn}
                className="font-px text-[7.5px] px-2 py-1.5 border-[3px] border-[#c6984b] bg-[#fbf4e4] hover:bg-[#e5cfac] text-[#14100c] pixel-shadow-sm inline-flex items-center gap-1 whitespace-nowrap cursor-pointer disabled:opacity-50"
              >
                <LogIn className="w-3.5 h-3.5 shrink-0 text-[#14100c]" />
                <span>{authBusy ? '…' : 'Sign In'}</span>
              </button>
            )}
          </div>
        </div>

        {/* Player Identity Bar */}
        <div className="flex items-center gap-2">
          <div className="flex-1 sm:flex-none flex items-center border-[3px] border-[#8b7257] bg-[#fbf4e4] px-2 py-1 gap-1.5 min-w-0">
            <span className="font-px text-[7px] text-[#5e4730] shrink-0">NAME</span>
            <input
              type="text"
              value={nameDraft}
              maxLength={16}
              onChange={(e) => setNameDraft(e.target.value)}
              onBlur={commitNickname}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  commitNickname();
                  (e.target as HTMLInputElement).blur();
                }
              }}
              aria-label="Player nickname"
              className="w-full sm:w-[130px] min-w-0 bg-transparent font-px text-[9px] text-[#1f150d] focus:outline-none"
            />
          </div>

          {onOpenAdmin && (
            <button
              type="button"
              onClick={onOpenAdmin}
              title="Open Admin Console"
              aria-label="Open Admin Console"
              className="font-px text-[7.5px] px-2 sm:px-2.5 py-2 border-[3px] border-[#8b7257] bg-[#2a1f15] hover:bg-[#38291c] text-[#f3e8d6] pixel-shadow-sm inline-flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Shield className="w-3.5 h-3.5 shrink-0 text-[#f4d18b]" />
              <span className="hidden sm:inline">Admin</span>
            </button>
          )}

          <div className="hidden sm:flex items-center gap-2 shrink-0">
            {signedInUser ? (
              <div className="flex items-center gap-2 border-[3px] border-[#c6984b] bg-[#fbf4e4] px-2.5 py-1">
                <div className="text-right leading-tight">
                  <div className="font-px text-[7.5px] text-[#5e4730]">GOOGLE LINKED</div>
                  {playerProfile && (
                    <div className="text-[15px] text-[#1f150d] tabular-nums">
                      {playerProfile.wins}W · {playerProfile.losses}L
                    </div>
                  )}
                </div>
                <button
                  type="button"
                  disabled={authBusy}
                  onClick={onGoogleSignOut}
                  title="Sign out"
                  className="p-1.5 border-2 border-[#4f3a26] bg-[#efe0c2] hover:bg-[#e5cfac] text-[#14100c] cursor-pointer"
                >
                  <LogOut className="w-3.5 h-3.5" />
                </button>
              </div>
            ) : (
              <button
                type="button"
                disabled={authBusy}
                onClick={onGoogleSignIn}
                className="font-px text-[8px] px-2.5 py-2 border-[3px] border-[#c6984b] bg-[#fbf4e4] hover:bg-[#e5cfac] text-[#14100c] pixel-shadow-sm inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer disabled:opacity-50"
              >
                <LogIn className="w-3.5 h-3.5 text-[#14100c]" />
                <span>{authBusy ? 'Signing In…' : 'Google Sign-In'}</span>
              </button>
            )}
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1 w-full max-w-[1040px] mx-auto px-3 sm:px-5 py-4 flex flex-col gap-4">
        {reconnectRoomCode && onReconnectRoom && (
          <div className="border-[3px] border-[#15803d] bg-[#ecfdf3] px-3.5 py-3 flex flex-wrap items-center justify-between gap-3 pixel-shadow-sm">
            <div className="min-w-0">
              <div className="font-px text-[9.5px] text-[#15803d]">
                ACTIVE SESSION · ROOM {reconnectRoomCode}
              </div>
              <p className="text-[17px] text-[#14532d] leading-snug mt-0.5">
                Disconnected mid-match? Jump right back into your seat.
              </p>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                disabled={Boolean(busyAction)}
                onClick={onReconnectRoom}
                className="pixel-btn text-[8.5px] px-3 py-2 bg-[#15803d] hover:bg-[#166534] text-white cursor-pointer disabled:opacity-50"
              >
                {busyAction === 'resume' ? 'Reconnecting…' : 'Reconnect'}
              </button>
              {onDismissReconnect && (
                <button
                  type="button"
                  disabled={Boolean(busyAction)}
                  onClick={onDismissReconnect}
                  title="Dismiss saved session"
                  className="font-px text-[8px] px-2 py-2 border-2 border-[#15803d] bg-[#fbf4e4] text-[#15803d] cursor-pointer disabled:opacity-50"
                >
                  X
                </button>
              )}
            </div>
          </div>
        )}

        {errorMessage && (
          <div className="border-[3px] border-[#7c2d12] bg-[#fdf1e8] px-3.5 py-2.5 flex items-center justify-between gap-3 pixel-shadow-sm">
            <span className="text-[18px] text-[#7c2d12] font-semibold">{errorMessage}</span>
            <button
              type="button"
              onClick={onClearError}
              className="font-px text-[8px] px-2 py-1 border-2 border-[#7c2d12] bg-[#fbf4e4] hover:bg-[#f6e4bc] text-[#7c2d12] cursor-pointer"
            >
              X
            </button>
          </div>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
          {/* Left Column: Host + Private Code Join */}
          <div className="lg:col-span-5 flex flex-col gap-4">
            {/* Host Match Card */}
            <section className="border-[3px] border-[#8b7257] bg-[#efe0c2] p-4 pixel-shadow space-y-3.5">
              <div className="flex items-center justify-between border-b-2 border-[#c4aa88] pb-2">
                <h2 className="font-px text-[11px] text-[#1f150d] flex items-center gap-2">
                  <Shield className="w-4 h-4 text-[#4f3a26]" />
                  HOST MATCH
                </h2>
                <span className="text-[15px] text-[#5e4730]">Edit anytime in lobby</span>
              </div>

              {/* Privacy Switch */}
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setHostPrivacy('public')}
                  className={`font-px text-[8.5px] py-2.5 px-2 border-[3px] border-[#4f3a26] inline-flex items-center justify-center gap-1.5 cursor-pointer ${
                    hostPrivacy === 'public'
                      ? 'bg-[#201710] text-[#f4d18b]'
                      : 'bg-[#fbf4e4] hover:bg-[#e5cfac] text-[#1f150d]'
                  }`}
                >
                  <Globe className="w-3.5 h-3.5" />
                  PUBLIC
                </button>
                <button
                  type="button"
                  onClick={() => setHostPrivacy('private')}
                  className={`font-px text-[8.5px] py-2.5 px-2 border-[3px] border-[#4f3a26] inline-flex items-center justify-center gap-1.5 cursor-pointer ${
                    hostPrivacy === 'private'
                      ? 'bg-[#201710] text-[#f4d18b]'
                      : 'bg-[#fbf4e4] hover:bg-[#e5cfac] text-[#1f150d]'
                  }`}
                >
                  <Lock className="w-3.5 h-3.5" />
                  PRIVATE
                </button>
              </div>

              {/* Room Size, HP & Cast Time Quick Pickers */}
              <div className="space-y-2.5">
                <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-1.5">
                  <span className="font-px text-[8px] text-[#5e4730] whitespace-nowrap">ROOM SIZE</span>
                  <div className="grid grid-cols-4 sm:flex gap-1">
                    {([2, 4, 6, 8] as const).map((cap) => (
                      <button
                        key={cap}
                        type="button"
                        onClick={() => setHostMaxPlayers(cap)}
                        className={`font-px text-[8px] px-2 py-1.5 sm:py-1 border-2 border-[#4f3a26] cursor-pointer whitespace-nowrap ${
                          hostMaxPlayers === cap
                            ? 'bg-[#201710] text-[#f4d18b]'
                            : 'bg-[#fbf4e4] hover:bg-[#e5cfac] text-[#1f150d]'
                        }`}
                      >
                        {cap}P
                      </button>
                    ))}
                  </div>
                </div>

                <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-1.5">
                  <span className="font-px text-[8px] text-[#5e4730] whitespace-nowrap">STARTING HP</span>
                  <div className="grid grid-cols-3 sm:flex gap-1">
                    {([60, 100, 150] as const).map((hp) => (
                      <button
                        key={hp}
                        type="button"
                        onClick={() => setHostHp(hp)}
                        className={`font-px text-[8px] px-2 py-1.5 sm:py-1 border-2 border-[#4f3a26] cursor-pointer ${
                          hostHp === hp
                            ? 'bg-[#14100c] text-[#f3e8d6]'
                            : 'bg-[#fbf4e4] hover:bg-[#e5cfac] text-[#1f150d]'
                        }`}
                      >
                        {hp}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-1.5">
                  <span className="font-px text-[8px] text-[#5e4730] whitespace-nowrap">
                    CAST TIME ({getTimeBracketStunMultiplier(hostCastTime)}× Stun)
                  </span>
                  <div className="grid grid-cols-5 sm:flex gap-1">
                    {([15, 20, 30, 45, 60] as const).map((sec) => (
                      <button
                        key={sec}
                        type="button"
                        onClick={() => setHostCastTime(sec)}
                        className={`font-px text-[8px] px-1.5 py-1.5 sm:py-1 border-2 border-[#4f3a26] cursor-pointer whitespace-nowrap ${
                          hostCastTime === sec
                            ? 'bg-[#14100c] text-[#f3e8d6]'
                            : 'bg-[#fbf4e4] hover:bg-[#e5cfac] text-[#1f150d]'
                        }`}
                      >
                        {sec}s
                      </button>
                    ))}
                  </div>
                </div>

                <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-1.5">
                  <span className="font-px text-[8px] text-[#5e4730] whitespace-nowrap">
                    COUNTER DRAW
                  </span>
                  <div className="grid grid-cols-4 sm:flex gap-1">
                    {([15, 20, 30, 45] as const).map((sec) => (
                      <button
                        key={sec}
                        type="button"
                        onClick={() => setHostCounterTime(sec)}
                        className={`font-px text-[8px] px-2 py-1.5 sm:py-1 border-2 border-[#4f3a26] cursor-pointer whitespace-nowrap ${
                          hostCounterTime === sec
                            ? 'bg-[#201710] text-[#f4d18b]'
                            : 'bg-[#fbf4e4] hover:bg-[#e5cfac] text-[#1f150d]'
                        }`}
                      >
                        {sec}s
                      </button>
                    ))}
                  </div>
                </div>

                <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-1.5">
                  <span className="font-px text-[8px] text-[#5e4730] whitespace-nowrap">
                    QUICK STAMPS
                  </span>
                  <div className="grid grid-cols-3 sm:flex gap-1">
                    {(
                      [
                        { value: 'stamp', label: 'Stamp' },
                        { value: 'preview', label: 'Guide' },
                        { value: 'none', label: 'Off' },
                      ] as const
                    ).map((opt) => (
                      <button
                        key={opt.value}
                        type="button"
                        onClick={() => setHostStampMode(opt.value)}
                        className={`font-px text-[7.5px] px-2 py-1.5 sm:py-1 border-2 border-[#4f3a26] cursor-pointer whitespace-nowrap ${
                          hostStampMode === opt.value
                            ? 'bg-[#201710] text-[#f4d18b]'
                            : 'bg-[#fbf4e4] hover:bg-[#e5cfac] text-[#1f150d]'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              <button
                type="button"
                disabled={Boolean(busyAction)}
                onClick={() => {
                  commitNickname();
                  onCreateRoom({
                    privacy: hostPrivacy,
                    maxPlayers: hostMaxPlayers,
                    maxHp: hostHp,
                    castTimeSec: hostCastTime,
                    counterTimeSec: hostCounterTime,
                    reactionWindowSec: 5,
                    stampMode: hostStampMode,
                  });
                }}
                className="pixel-btn w-full bg-[#14100c] hover:bg-[#2a1f15] text-[#f3e8d6] text-[10px] py-3 cursor-pointer disabled:opacity-50"
              >
                {busyAction === 'create'
                  ? 'CREATING ROOM…'
                  : `CREATE ${hostPrivacy.toUpperCase()} ROOM`}
              </button>
            </section>

            {/* Join Private Room Code */}
            <section className="border-[3px] border-[#8b7257] bg-[#efe0c2] p-4 pixel-shadow space-y-3">
              <div className="flex items-center justify-between border-b-2 border-[#c4aa88] pb-2">
                <h2 className="font-px text-[11px] text-[#1f150d] flex items-center gap-2">
                  <KeyRound className="w-4 h-4 text-[#4f3a26]" />
                  PRIVATE CODE
                </h2>
                <span className="text-[15px] text-[#5e4730]">6-letter code</span>
              </div>

              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  commitNickname();
                  if (codeInput.trim().length === 6) {
                    onJoinRoom(codeInput.trim().toUpperCase());
                  }
                }}
                className="flex gap-2"
              >
                <input
                  type="text"
                  value={codeInput}
                  maxLength={6}
                  placeholder="EX: K7M4QX"
                  onChange={(e) =>
                    setCodeInput(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6))
                  }
                  className="flex-1 min-w-0 border-[3px] border-[#4f3a26] bg-[#fbf4e4] px-3 py-2 font-px text-[12px] tracking-[0.2em] text-center text-[#1f150d] placeholder:text-[#9e876c] uppercase focus:outline-none focus:bg-[#fffaf0]"
                />
                <button
                  type="submit"
                  disabled={Boolean(busyAction) || codeInput.trim().length !== 6}
                  className="pixel-btn bg-[#201710] hover:bg-[#38291c] text-[#f4d18b] text-[9.5px] px-4 py-2 cursor-pointer disabled:bg-[#d8c7aa] disabled:text-[#6b533b] disabled:border-[#9a7e5c] disabled:opacity-100 disabled:shadow-none disabled:cursor-not-allowed"
                >
                  {busyAction === 'join' ? '…' : 'JOIN'}
                </button>
              </form>
            </section>
          </div>

          {/* Right Column: Live Public Matches Browser */}
          <section className="lg:col-span-7 border-[3px] border-[#8b7257] bg-[#efe0c2] p-4 pixel-shadow flex flex-col gap-3 min-h-[380px]">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b-2 border-[#c4aa88] pb-2.5">
              <h2 className="font-px text-[11px] text-[#1f150d] flex items-center gap-2">
                <Users className="w-4 h-4 text-[#4f3a26]" />
                PUBLIC MATCHES ({filteredRooms.length})
              </h2>
              <button
                type="button"
                onClick={() => void loadRooms()}
                disabled={loadingRooms}
                className="font-px text-[8px] px-2.5 py-1.5 border-2 border-[#4f3a26] bg-[#fbf4e4] hover:bg-[#e5cfac] text-[#1f150d] inline-flex items-center gap-1.5 cursor-pointer"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${loadingRooms ? 'animate-spin' : ''}`} />
                <span>Refresh</span>
              </button>
            </div>

            {/* Cast-Time Bracket Filter */}
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[16px] text-[#5e4730] mr-1">Filter Cast Time:</span>
              {BRACKET_FILTERS.map((b) => (
                <button
                  key={String(b)}
                  type="button"
                  onClick={() => setBracketFilter(b)}
                  className={`font-px text-[7.5px] px-2 py-1 border-2 border-[#4f3a26] cursor-pointer ${
                    bracketFilter === b
                      ? 'bg-[#201710] text-[#f4d18b]'
                      : 'bg-[#fbf4e4] hover:bg-[#e5cfac] text-[#1f150d]'
                  }`}
                >
                  {b === 'all' ? 'ALL' : `${b}s`}
                </button>
              ))}
            </div>

            {/* Room List */}
            {filteredRooms.length === 0 ? (
              <div className="flex-1 border-[3px] border-dashed border-[#9e876c] bg-[#fbf4e4] flex flex-col items-center justify-center p-6 text-center gap-2">
                <p className="font-px text-[10px] text-[#5e4730]">NO OPEN PUBLIC LOBBIES YET</p>
                <p className="text-[18px] text-[#5e4730] max-w-[340px]">
                  Create a Public Room on the left to open a duel table, or share a Private Code link with a friend.
                </p>
              </div>
            ) : (
              <div className="flex flex-col gap-2 max-h-[420px] overflow-y-auto pr-0.5">
                {filteredRooms.map((room) => (
                  <div
                    key={room.code}
                    className="border-[3px] border-[#4f3a26] bg-[#fbf4e4] hover:bg-[#fffaf0] px-3 py-2.5 flex flex-wrap items-center justify-between gap-2 transition-colors"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="font-px text-[10px] text-[#1f150d] truncate">
                          {room.hostNickname}
                        </span>
                        <span className="font-px text-[7.5px] px-1.5 py-0.5 border border-[#4f3a26] bg-[#efe0c2] text-[#5e4730]">
                          {room.code}
                        </span>
                      </div>
                      <div className="text-[17px] text-[#5e4730] tabular-nums mt-0.5">
                        {room.maxHp} HP · {room.castTimeSec}s Cast Time (
                        {getTimeBracketStunMultiplier(room.castTimeSec)}× Stun) ·{' '}
                        {room.counterTimeSec}s Counter Draw
                        {room.activeMatchCount > 0 && (
                          <span className="text-[#7c2d12] font-bold">
                            {' '}
                            · {room.activeMatchCount} {room.activeMatchCount === 1 ? 'Duel' : 'Duels'} Live
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="flex items-center gap-2.5 shrink-0">
                      <span className="font-px text-[8.5px] text-[#166534] tabular-nums">
                        {room.playerCount}/{room.maxPlayers}
                      </span>
                      <button
                        type="button"
                        disabled={Boolean(busyAction)}
                        onClick={() => {
                          commitNickname();
                          onJoinRoom(room.code);
                        }}
                        className="pixel-btn bg-[#14100c] hover:bg-[#2a1f15] text-[#f3e8d6] text-[8.5px] px-3 py-2 cursor-pointer disabled:opacity-45"
                      >
                        JOIN
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      </main>
    </div>
  );
};
