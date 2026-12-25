import React, { useState } from 'react';
import {
  Check,
  Copy,
  Globe,
  Link2,
  Lock,
  LogOut,
  Play,
  ShieldCheck,
  UserX,
} from 'lucide-react';
import type { LobbySettings, RoomSnapshot } from '../engine/multiplayerTypes';
import { getTimeBracketStunMultiplier } from '../engine/sigilRegistry';
import { WizardSprite } from './PixelIcons';

interface WaitingLobbyScreenProps {
  snapshot: RoomSnapshot;
  connectionState: 'disconnected' | 'connecting' | 'connected' | 'reconnecting';
  noticeMessage: string | null;
  onUpdateSettings: (patch: Partial<LobbySettings>) => void;
  onToggleReady: (ready: boolean) => void;
  onStartMatch: () => void;
  onKickGuest: () => void;
  onLeaveLobby: () => void;
}

export const WaitingLobbyScreen: React.FC<WaitingLobbyScreenProps> = ({
  snapshot,
  connectionState,
  noticeMessage,
  onUpdateSettings,
  onToggleReady,
  onStartMatch,
  onKickGuest,
  onLeaveLobby,
}) => {
  const [copiedType, setCopiedType] = useState<'code' | 'link' | null>(null);

  const isHost = snapshot.mySeat === 0;
  const hostSeat = snapshot.seats[0];
  const guestSeat = snapshot.seats[1];
  const settings = snapshot.settings;

  const inviteUrl = `${window.location.origin}${window.location.pathname}?room=${snapshot.code}`;

  const copyText = async (text: string, kind: 'code' | 'link') => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedType(kind);
      window.setTimeout(() => setCopiedType(null), 1800);
    } catch {
      // Fallback copy if clipboard API blocked
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      try {
        document.execCommand('copy');
        setCopiedType(kind);
        window.setTimeout(() => setCopiedType(null), 1800);
      } finally {
        document.body.removeChild(ta);
      }
    }
  };

  const canStart = isHost && Boolean(guestSeat) && Boolean(guestSeat?.ready);

  return (
    <div className="min-h-[100dvh] w-full bg-[#f4f4f5] text-[#111] flex flex-col">
      {/* Top Crimson / Cobalt Split Bar */}
      <div aria-hidden="true" className="w-full h-1.5 flex shrink-0">
        <div className="w-1/2 h-full bg-[#d62828]" />
        <div className="w-1/2 h-full bg-[#1d4ed8]" />
      </div>

      {/* Header */}
      <header className="w-full border-b-[3px] border-[#111] bg-white px-3 sm:px-5 py-2 sm:py-2.5 flex flex-col sm:flex-row sm:flex-wrap sm:items-center sm:justify-between gap-2 sm:gap-2.5">
        <div className="flex items-center gap-2 min-w-0">
          <button
            type="button"
            onClick={onLeaveLobby}
            className="font-px text-[8px] px-2.5 py-1.5 sm:py-2 border-[3px] border-[#111] bg-white hover:bg-[#fef2f2] text-[#d62828] pixel-shadow-sm inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5 shrink-0" />
            <span>
              Leave<span className="hidden sm:inline"> Lobby</span>
            </span>
          </button>
          <div className="min-w-0">
            <h1 className="font-px text-[11px] sm:text-[12px] text-[#111] leading-none truncate">
              DUEL STAGING BAY
            </h1>
            <p className="hidden sm:block text-[16px] text-[#555] leading-none mt-1">
              {settings.privacy === 'public' ? 'Public Match' : 'Private Match'} ·{' '}
              {guestSeat ? '2/2 Duelists Seated' : 'Waiting for Challenger (1/2)'}
            </p>
          </div>
        </div>

        {/* Room Code + One-Tap Copy Code / Invite Link */}
        <div className="flex items-center gap-1.5 sm:gap-2 flex-nowrap w-full sm:w-auto">
          <div className="border-[3px] border-[#111] bg-[#fafafa] px-2 sm:px-3 py-1.5 flex items-center gap-1.5 sm:gap-2 shrink-0">
            <span className="font-px text-[7px] sm:text-[7.5px] text-[#555]">CODE</span>
            <span className="font-px text-[11px] sm:text-[13px] tracking-[0.14em] sm:tracking-[0.22em] text-[#111] whitespace-nowrap">
              {snapshot.code}
            </span>
          </div>

          <button
            type="button"
            onClick={() => void copyText(snapshot.code, 'code')}
            className="font-px text-[7.5px] sm:text-[8px] px-2 sm:px-2.5 py-2 border-[3px] border-[#111] bg-white hover:bg-[#f4f4f5] text-[#111] pixel-shadow-sm inline-flex items-center justify-center gap-1 whitespace-nowrap shrink-0 flex-1 sm:flex-none cursor-pointer"
          >
            {copiedType === 'code' ? (
              <>
                <Check className="w-3.5 h-3.5 text-[#15803d] shrink-0" />
                <span className="text-[#15803d]">Copied!</span>
              </>
            ) : (
              <>
                <Copy className="w-3.5 h-3.5 shrink-0" />
                <span>
                  Copy<span className="hidden sm:inline"> Code</span>
                </span>
              </>
            )}
          </button>

          <button
            type="button"
            onClick={() => void copyText(inviteUrl, 'link')}
            className="font-px text-[7.5px] sm:text-[8px] px-2 sm:px-2.5 py-2 border-[3px] border-[#111] bg-[#1d4ed8] hover:bg-[#1e40af] text-white pixel-shadow-sm inline-flex items-center justify-center gap-1 whitespace-nowrap shrink-0 flex-1 sm:flex-none cursor-pointer"
          >
            {copiedType === 'link' ? (
              <>
                <Check className="w-3.5 h-3.5 shrink-0" />
                <span>Copied!</span>
              </>
            ) : (
              <>
                <Link2 className="w-3.5 h-3.5 shrink-0" />
                <span>
                  <span className="sm:hidden">Invite</span>
                  <span className="hidden sm:inline">Copy Invite Link</span>
                </span>
              </>
            )}
          </button>
        </div>
      </header>

      {connectionState === 'reconnecting' && (
        <div className="bg-[#fef3c7] border-b-2 border-[#111] px-4 py-1.5 text-center font-px text-[8.5px] text-[#92400e]">
          RECONNECTING TO LOBBY…
        </div>
      )}

      {noticeMessage && (
        <div className="bg-[#eff6ff] border-b-2 border-[#111] px-4 py-1.5 text-center text-[18px] text-[#1e3a8a]">
          {noticeMessage}
        </div>
      )}

      <main className="flex-1 w-full max-w-[1000px] mx-auto px-3 sm:px-5 py-2.5 sm:py-5 flex flex-col gap-2.5 sm:gap-5">
        {/* Among Us-Style 2-Duelist Staging Pedestals (side-by-side on mobile & desktop) */}
        <section className="grid grid-cols-2 gap-2.5 sm:gap-4">
          {/* P1 Crimson Host Seat */}
          <div className="border-[4px] border-[#111] bg-white pixel-shadow-red p-2.5 sm:p-4 flex flex-col items-center text-center relative min-w-0">
            <div className="w-full flex items-center justify-between gap-1 mb-1.5 sm:mb-2">
              <span className="font-px text-[7px] sm:text-[8px] px-1.5 sm:px-2 py-0.5 sm:py-1 border-2 border-[#111] bg-[#d62828] text-white whitespace-nowrap truncate">
                P1<span className="hidden sm:inline"> · HOST</span>
              </span>
              <span className="font-px text-[7px] sm:text-[8px] text-[#15803d] whitespace-nowrap">
                READY
              </span>
            </div>

            <div className="h-[76px] sm:h-[126px] flex items-end justify-center my-0.5 sm:my-1">
              <div className="animate-mage-idle-bob">
                <WizardSprite playerIndex={0} className="w-[52px] h-[74px] sm:w-[82px] sm:h-[116px]" />
              </div>
            </div>
            <div className="w-3/4 h-[5px] sm:h-[6px] bg-[#111] mb-1.5 sm:mb-2" />

            <div className="font-px text-[9.5px] sm:text-[12px] text-[#111] max-w-full truncate">
              {hostSeat?.nickname ?? 'Host'} {snapshot.mySeat === 0 ? '(You)' : ''}
            </div>
            <p className="text-[13.5px] sm:text-[16px] text-[#555] mt-0.5 leading-tight">
              <span className="hidden sm:inline">Crimson Duelist · </span>Moves First
            </p>
          </div>

          {/* P2 Cobalt Challenger Seat */}
          <div className="border-[4px] border-[#111] bg-white pixel-shadow-blue p-2.5 sm:p-4 flex flex-col items-center text-center relative min-w-0">
            <div className="w-full flex items-center justify-between gap-1 mb-1.5 sm:mb-2">
              <span className="font-px text-[7px] sm:text-[8px] px-1.5 sm:px-2 py-0.5 sm:py-1 border-2 border-[#111] bg-[#1d4ed8] text-white whitespace-nowrap truncate">
                P2<span className="hidden sm:inline"> · CHALLENGER</span>
              </span>
              {guestSeat ? (
                <div className="flex items-center gap-1 shrink-0">
                  <span
                    className={`font-px text-[7px] sm:text-[8px] whitespace-nowrap ${
                      guestSeat.ready ? 'text-[#15803d]' : 'text-[#b45309]'
                    }`}
                  >
                    {guestSeat.ready ? 'READY' : 'WAIT'}
                  </span>
                  {isHost && (
                    <button
                      type="button"
                      onClick={onKickGuest}
                      title="Kick challenger"
                      className="p-0.5 sm:p-1 border-2 border-[#111] bg-white hover:bg-[#fef2f2] text-[#d62828] cursor-pointer"
                    >
                      <UserX className="w-3 h-3 sm:w-3.5 sm:h-3.5" />
                    </button>
                  )}
                </div>
              ) : (
                <span className="font-px text-[7px] sm:text-[8px] text-[#777] whitespace-nowrap">
                  OPEN
                </span>
              )}
            </div>

            {guestSeat ? (
              <>
                <div className="h-[76px] sm:h-[126px] flex items-end justify-center my-0.5 sm:my-1">
                  <div className="animate-mage-idle-bob" style={{ animationDelay: '280ms' }}>
                    <WizardSprite playerIndex={1} className="w-[52px] h-[74px] sm:w-[82px] sm:h-[116px]" />
                  </div>
                </div>
                <div className="w-3/4 h-[5px] sm:h-[6px] bg-[#111] mb-1.5 sm:mb-2" />
                <div className="font-px text-[9.5px] sm:text-[12px] text-[#111] max-w-full truncate">
                  {guestSeat.nickname} {snapshot.mySeat === 1 ? '(You)' : ''}
                </div>
                <p className="text-[13.5px] sm:text-[16px] text-[#555] mt-0.5 leading-tight">
                  <span className="hidden sm:inline">Cobalt Duelist · </span>Moves Second
                </p>
              </>
            ) : (
              <div className="h-[104px] sm:h-[168px] flex flex-col items-center justify-center gap-1.5 sm:gap-2 text-[#666]">
                <div className="w-11 h-11 sm:w-16 sm:h-16 border-[3px] border-dashed border-[#94a3b8] flex items-center justify-center font-px text-[13px] sm:text-[16px] text-[#94a3b8]">
                  ?
                </div>
                <p className="font-px text-[7.5px] sm:text-[9px] text-[#555]">WAITING…</p>
                <p className="text-[13.5px] sm:text-[17px] leading-tight">
                  Share <strong className="text-[#111]">{snapshot.code}</strong>
                  <span className="hidden sm:inline"> or copy the invite link</span>
                </p>
              </div>
            )}
          </div>
        </section>

        {/* Match Rules Panel (Host Live Editable, Challenger Live Read-Only) */}
        <section className="border-[3px] border-[#111] bg-white p-3 sm:p-4 pixel-shadow space-y-2.5 sm:space-y-3">
          <div className="flex items-center justify-between gap-2 border-b-2 border-[#e5e5e5] pb-1.5 sm:pb-2">
            <h2 className="font-px text-[9px] sm:text-[10px] text-[#111] whitespace-nowrap truncate">
              MATCH RULES<span className="hidden sm:inline"> {isHost ? '(HOST CONTROLS)' : '(HOST SETTINGS)'}</span>
            </h2>
            <span className="text-[14px] sm:text-[16px] text-[#555] whitespace-nowrap shrink-0">
              <span className="hidden sm:inline">Stun Multiplier: </span>
              <span className="sm:hidden">Stun: </span>
              <strong>{getTimeBracketStunMultiplier(settings.castTimeSec)}×</strong>
            </span>
          </div>

          <div className="grid grid-cols-2 lg:grid-cols-6 gap-2.5 sm:gap-3">
            {/* Privacy */}
            <div className="space-y-1.5">
              <div className="font-px text-[7.5px] text-[#555]">VISIBILITY</div>
              <div className="grid grid-cols-2 gap-1">
                {(['public', 'private'] as const).map((p) => (
                  <button
                    key={p}
                    type="button"
                    disabled={!isHost}
                    onClick={() => onUpdateSettings({ privacy: p })}
                    className={`font-px text-[7.5px] py-1.5 border-2 border-[#111] inline-flex items-center justify-center gap-1 cursor-pointer disabled:cursor-default ${
                      settings.privacy === p
                        ? 'bg-[#111] text-white'
                        : 'bg-white text-[#111] disabled:opacity-50'
                    }`}
                  >
                    {p === 'public' ? <Globe className="w-3 h-3" /> : <Lock className="w-3 h-3" />}
                    {p === 'public' ? 'Pub' : 'Priv'}
                  </button>
                ))}
              </div>
            </div>

            {/* Max HP */}
            <div className="space-y-1.5">
              <div className="font-px text-[7.5px] text-[#555]">STARTING HP</div>
              <div className="grid grid-cols-3 gap-1">
                {([60, 100, 150] as const).map((hp) => (
                  <button
                    key={hp}
                    type="button"
                    disabled={!isHost}
                    onClick={() => onUpdateSettings({ maxHp: hp })}
                    className={`font-px text-[7.5px] py-1.5 border-2 border-[#111] cursor-pointer disabled:cursor-default ${
                      settings.maxHp === hp
                        ? 'bg-[#d62828] text-white'
                        : 'bg-white text-[#111] disabled:opacity-50'
                    }`}
                  >
                    {hp}
                  </button>
                ))}
              </div>
            </div>

            {/* Cast Time */}
            <div className="space-y-1.5 col-span-2 lg:col-span-1">
              <div className="font-px text-[7.5px] text-[#555]">CAST TIMER</div>
              <div className="grid grid-cols-5 gap-1">
                {([15, 20, 30, 45, 60] as const).map((sec) => (
                  <button
                    key={sec}
                    type="button"
                    disabled={!isHost}
                    onClick={() => onUpdateSettings({ castTimeSec: sec })}
                    className={`font-px text-[7px] py-1.5 border-2 border-[#111] cursor-pointer disabled:cursor-default ${
                      settings.castTimeSec === sec
                        ? 'bg-[#1d4ed8] text-white'
                        : 'bg-white text-[#111] disabled:opacity-50'
                    }`}
                  >
                    {sec}
                  </button>
                ))}
              </div>
            </div>

            {/* Counter Time */}
            <div className="space-y-1.5">
              <div className="font-px text-[7.5px] text-[#555]">COUNTER TIMER</div>
              <div className="grid grid-cols-4 gap-1">
                {([10, 15, 20, 30] as const).map((sec) => (
                  <button
                    key={sec}
                    type="button"
                    disabled={!isHost}
                    onClick={() => onUpdateSettings({ counterTimeSec: sec })}
                    className={`font-px text-[7px] py-1.5 border-2 border-[#111] cursor-pointer disabled:cursor-default ${
                      settings.counterTimeSec === sec
                        ? 'bg-[#111] text-white'
                        : 'bg-white text-[#111] disabled:opacity-50'
                    }`}
                  >
                    {sec}s
                  </button>
                ))}
              </div>
            </div>

            {/* Reaction Window */}
            <div className="space-y-1.5">
              <div className="font-px text-[7.5px] text-[#555]">REACTION</div>
              <div className="grid grid-cols-3 gap-1">
                {([10, 15, 20] as const).map((sec) => (
                  <button
                    key={sec}
                    type="button"
                    disabled={!isHost}
                    onClick={() => onUpdateSettings({ reactionWindowSec: sec })}
                    className={`font-px text-[7.5px] py-1.5 border-2 border-[#111] cursor-pointer disabled:cursor-default ${
                      settings.reactionWindowSec === sec
                        ? 'bg-[#111] text-white'
                        : 'bg-white text-[#111] disabled:opacity-50'
                    }`}
                  >
                    {sec}s
                  </button>
                ))}
              </div>
            </div>

            {/* Quick Stamps */}
            <div className="space-y-1.5 col-span-2 lg:col-span-1">
              <div className="font-px text-[7.5px] text-[#555]">STAMPS</div>
              <div className="grid grid-cols-3 gap-1">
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
                    disabled={!isHost}
                    onClick={() => onUpdateSettings({ stampMode: opt.value })}
                    className={`font-px text-[7px] py-1.5 border-2 border-[#111] cursor-pointer disabled:cursor-default ${
                      (settings.stampMode ?? 'stamp') === opt.value
                        ? 'bg-[#111] text-white'
                        : 'bg-white text-[#111] disabled:opacity-50'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>
          </div>
        </section>

        {/* Bottom Primary Action Row */}
        <div className="flex items-center justify-center pt-1">
          {isHost ? (
            <button
              type="button"
              disabled={!canStart}
              onClick={onStartMatch}
              className="pixel-btn w-full max-w-[380px] bg-[#15803d] hover:bg-[#166534] text-white text-[10px] sm:text-[11px] min-h-[46px] sm:min-h-[54px] px-4 sm:px-6 inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
            >
              <Play className="w-4 h-4 fill-current" />
              <span>
                {!guestSeat
                  ? 'WAITING FOR CHALLENGER…'
                  : !guestSeat.ready
                    ? `WAITING FOR ${guestSeat.nickname.toUpperCase()} TO READY…`
                    : 'START ONLINE DUEL!'}
              </span>
            </button>
          ) : (
            <button
              type="button"
              onClick={() => onToggleReady(!guestSeat?.ready)}
              className={`pixel-btn w-full max-w-[380px] text-[10px] sm:text-[11px] min-h-[46px] sm:min-h-[54px] px-4 sm:px-6 inline-flex items-center justify-center gap-2 cursor-pointer ${
                guestSeat?.ready
                  ? 'bg-[#15803d] hover:bg-[#166534] text-white'
                  : 'bg-[#fef3c7] hover:bg-[#fde68a] text-[#111]'
              }`}
            >
              <ShieldCheck className="w-4 h-4" />
              <span>{guestSeat?.ready ? 'READY! (CLICK TO UNREADY)' : 'CLICK TO READY UP'}</span>
            </button>
          )}
        </div>
      </main>
    </div>
  );
};
