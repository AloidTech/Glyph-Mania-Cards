import React, { useMemo, useState } from 'react';
import {
  Check,
  Copy,
  Crown,
  Globe,
  Link2,
  Lock,
  LogOut,
  Settings,
  Swords,
  Wifi,
  WifiOff,
  X,
} from 'lucide-react';
import type { LobbySettings, RoomMaxPlayers, RoomSnapshot } from '../engine/multiplayerTypes';
import { getTimeBracketStunMultiplier } from '../engine/sigilRegistry';
import type { ConnectionState } from '../services/multiplayerClient';
import { ChallengePopupModal } from './ChallengePopupModal';
import { getMemberStatusPresentation, RoomMemberList } from './RoomMemberList';
import { WizardSprite } from './PixelIcons';

interface WaitingLobbyScreenProps {
  snapshot: RoomSnapshot;
  connectionState: ConnectionState;
  noticeMessage: string | null;
  rulesErrorMessage?: string | null;
  onClearNotice?: () => void;
  onUpdateSettings: (patch: Partial<LobbySettings>) => void;
  onToggleReady: (ready: boolean) => void;
  onChallengeMember: (targetMemberId: string) => void;
  onRespondChallenge: (challengeId: string, accept: boolean) => void;
  onCancelChallenge: (challengeId: string) => void;
  onKickMember: (targetMemberId: string) => void;
  onLeaveLobby: () => void;
}

export const WaitingLobbyScreen: React.FC<WaitingLobbyScreenProps> = ({
  snapshot,
  connectionState,
  noticeMessage,
  rulesErrorMessage,
  onClearNotice,
  onUpdateSettings,
  onToggleReady,
  onChallengeMember,
  onRespondChallenge,
  onCancelChallenge,
  onKickMember,
  onLeaveLobby,
}) => {
  const [copiedType, setCopiedType] = useState<'code' | 'link' | null>(null);

  const isHost = snapshot.isHost;
  const members = snapshot.members;
  const myMember = useMemo(
    () => members.find((m) => m.memberId === snapshot.myMemberId) ?? null,
    [members, snapshot.myMemberId],
  );
  const pairedMember = useMemo(
    () =>
      snapshot.lastPairedMemberId
        ? members.find((m) => m.memberId === snapshot.lastPairedMemberId) ?? null
        : null,
    [members, snapshot.lastPairedMemberId],
  );

  const settings = snapshot.settings;
  const isTwoPlayerMode = settings.maxPlayers === 2;
  const rulesLocked = !isHost || connectionState !== 'connected';
  const twoPlayerOpponent = useMemo(
    () => (isTwoPlayerMode ? members.find((m) => m.memberId !== snapshot.myMemberId) ?? null : null),
    [isTwoPlayerMode, members, snapshot.myMemberId],
  );
  const twoPlayerOppStatus = twoPlayerOpponent
    ? getMemberStatusPresentation(twoPlayerOpponent)
    : null;
  const twoPlayerReadyCount =
    (myMember?.ready ? 1 : 0) + (twoPlayerOpponent?.ready ? 1 : 0);
  const twoPlayerStarting = Boolean(
    myMember?.status === 'matching' || twoPlayerOpponent?.status === 'matching',
  );
  const myStatus = myMember ? getMemberStatusPresentation(myMember) : null;
  const pairedStatus = pairedMember ? getMemberStatusPresentation(pairedMember) : null;
  const amIBusy = Boolean(
    myMember && (myMember.status === 'matching' || myMember.status === 'in-battle'),
  );
  const amIReady = Boolean(myMember?.ready);
  const activeIncomingChallenge = snapshot.incomingChallenges[0] ?? null;

  const outgoingToPaired = Boolean(
    pairedMember && snapshot.outgoingChallenge?.targetId === pairedMember.memberId,
  );
  const incomingFromPaired = pairedMember
    ? snapshot.incomingChallenges.find((ch) => ch.challengerId === pairedMember.memberId) ?? null
    : null;
  const canChallengePaired = Boolean(
    pairedMember &&
      !amIBusy &&
      pairedMember.status === 'ready' &&
      !outgoingToPaired &&
      !incomingFromPaired,
  );

  const ruleBtnClass = (active: boolean, extraDisabled = false) => {
    const locked = rulesLocked || extraDisabled;
    if (locked) {
      return active
        ? 'bg-[#2a2119] text-[#e5cfa1] border-2 border-[#6e5a44] cursor-not-allowed opacity-95 touch-manipulation'
        : 'bg-[#e6d8be]/75 text-[#8a7257] border-2 border-dashed border-[#a68f74] cursor-not-allowed opacity-70 touch-manipulation';
    }
    return active
      ? 'bg-[#201710] text-[#f4d18b] border-2 border-[#4f3a26] cursor-pointer touch-manipulation'
      : 'bg-[#fbf4e4] hover:bg-[#e5cfac] active:bg-[#d8be92] text-[#1f150d] border-2 border-[#4f3a26] cursor-pointer touch-manipulation';
  };

  const copyText = async (text: string, type: 'code' | 'link') => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedType(type);
      window.setTimeout(() => setCopiedType((cur) => (cur === type ? null : cur)), 1800);
    } catch {
      // Ignore clipboard permission errors
    }
  };

  const inviteUrl =
    typeof window !== 'undefined'
      ? `${window.location.origin}/online?room=${snapshot.code}`
      : `/online?room=${snapshot.code}`;

  return (
    <div className="min-h-[100dvh] w-full bg-[#14100c] text-[#1f150d] flex flex-col">
      {/* Incoming Duel Challenge Popup */}
      <ChallengePopupModal
        challenge={activeIncomingChallenge}
        settings={settings}
        onAccept={(cid) => onRespondChallenge(cid, true)}
        onDecline={(cid) => onRespondChallenge(cid, false)}
      />

      {/* Header */}
      <header className="w-full border-b-[3px] border-[#8b7257] bg-[#201710] text-[#f3e8d6] px-3 sm:px-5 py-2.5 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={onLeaveLobby}
            className="font-px text-[8px] px-2.5 py-2 border-[3px] border-[#8b7257] bg-[#2a1f15] hover:bg-[#3f1919] text-[#fecaca] pixel-shadow-sm inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>Leave Room</span>
          </button>
          <div>
            <div className="flex items-center gap-2">
              <span className="font-px text-[12px] sm:text-[14px] text-[#f4d18b] tracking-[0.14em]">
                ROOM {snapshot.code}
              </span>
              <span className="font-px text-[7.5px] px-1.5 py-0.5 border-2 border-[#8b7257] bg-[#2a1f15] text-[#f3e8d6] inline-flex items-center gap-1">
                {settings.privacy === 'public' ? (
                  <>
                    <Globe className="w-3 h-3 text-[#4ade80]" /> PUBLIC
                  </>
                ) : (
                  <>
                    <Lock className="w-3 h-3 text-[#93c5fd]" /> PRIVATE
                  </>
                )}
              </span>
              <span className="hidden sm:inline-flex font-px text-[7.5px] text-[#cbb89d] tabular-nums">
                · {members.length}/{settings.maxPlayers} PLAYERS
              </span>
            </div>
            <div className="text-[15px] text-[#cbb89d] flex items-center gap-1.5 mt-0.5">
              {connectionState === 'connected' ? (
                <>
                  <Wifi className="w-3.5 h-3.5 text-[#4ade80]" />
                  <span>
                    {isTwoPlayerMode
                      ? 'Connected · Auto-starts when both players are ready'
                      : 'Connected · Challenge any Ready member below'}
                  </span>
                </>
              ) : (
                <>
                  <WifiOff className="w-3.5 h-3.5 text-[#fbbf24]" />
                  <span>
                    {connectionState === 'reconnecting'
                      ? 'Reconnecting to server…'
                      : 'Connecting…'}
                  </span>
                </>
              )}
            </div>
          </div>
        </div>

        {/* Share Controls */}
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => void copyText(snapshot.code, 'code')}
            className="font-px text-[8px] px-2.5 py-2 border-2 border-[#8b7257] bg-[#fbf4e4] hover:bg-[#efe0c2] text-[#1f150d] inline-flex items-center gap-1.5 cursor-pointer"
          >
            {copiedType === 'code' ? (
              <Check className="w-3.5 h-3.5 text-[#15803d]" />
            ) : (
              <Copy className="w-3.5 h-3.5" />
            )}
            <span>{copiedType === 'code' ? 'Copied!' : 'Copy Code'}</span>
          </button>
          <button
            type="button"
            onClick={() => void copyText(inviteUrl, 'link')}
            className="font-px text-[8px] px-2.5 py-2 border-2 border-[#c6984b] bg-[#2a1f15] hover:bg-[#38291c] text-[#f4d18b] hover:text-[#fff8e6] inline-flex items-center gap-1.5 cursor-pointer"
          >
            {copiedType === 'link' ? (
              <Check className="w-3.5 h-3.5 text-[#86efac]" />
            ) : (
              <Link2 className="w-3.5 h-3.5" />
            )}
            <span>{copiedType === 'link' ? 'Link Copied!' : 'Invite Link'}</span>
          </button>
        </div>
      </header>

      <main className="flex-1 w-full max-w-[980px] mx-auto px-3 sm:px-5 py-4 flex flex-col gap-4">
        {noticeMessage && (
          <div className="border-[3px] border-[#c6984b] bg-[#fbf4e4] px-3.5 py-2 text-[18px] text-[#1f150d] pixel-shadow-sm flex items-center justify-between gap-3">
            <span>{noticeMessage}</span>
            {onClearNotice && (
              <button
                type="button"
                onClick={onClearNotice}
                aria-label="Dismiss notice"
                className="font-px text-[8px] px-1.5 py-0.5 border border-[#4f3a26] bg-[#efe0c2] hover:bg-[#e5cfac] text-[#1f150d] cursor-pointer shrink-0"
              >
                <X className="w-3 h-3" />
              </button>
            )}
          </div>
        )}

        {isTwoPlayerMode ? (
          /* ══════════════ 2P AUTO-MATCH DUEL UI ══════════════ */
          <div className="border-[3px] border-[#8b7257] bg-[#2a1f15]/95 p-3.5 sm:p-4 pixel-shadow space-y-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b-2 border-[#5e4730] pb-2">
              <div className="font-px text-[9.5px] sm:text-[10.5px] text-[#f4d18b] flex items-center gap-2">
                <Swords className="w-4 h-4 shrink-0" />
                <span>1V1 AUTO-MATCH DUEL</span>
              </div>
              <span
                className={`font-px text-[7.5px] px-2 py-0.5 border ${
                  twoPlayerStarting
                    ? 'bg-[#15803d] border-[#86efac] text-[#f6fdf7] animate-pulse'
                    : twoPlayerOpponent
                      ? 'bg-[#34261a] border-[#c6984b] text-[#f4d18b]'
                      : 'bg-[#201710] border-[#8b7257] text-[#cbb89d]'
                }`}
              >
                {twoPlayerStarting
                  ? 'STARTING DUEL!'
                  : !twoPlayerOpponent
                    ? 'WAITING 1/2'
                    : `READY ${twoPlayerReadyCount}/2`}
              </span>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-[1fr_auto_1fr] gap-3 items-stretch">
              {/* LEFT CARD: YOU */}
              <div
                className={`border-[3px] p-4 pixel-shadow-sm flex flex-col justify-between gap-3 transition-colors duration-200 ${
                  amIReady
                    ? 'border-[#15803d] bg-[#e9f5ec] ring-2 ring-[#16a34a]/35'
                    : 'border-[#7c2d12] bg-[#f8ede4]'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5">
                    <span
                      className={`font-px text-[8px] px-2 py-0.5 text-[#fff6e8] transition-colors ${
                        amIReady ? 'bg-[#15803d]' : 'bg-[#7c2d12]'
                      }`}
                    >
                      YOU
                    </span>
                    {isHost && (
                      <span className="font-px text-[7.5px] px-1.5 py-0.5 bg-[#201710] text-[#f4d18b] border border-[#c6984b] inline-flex items-center gap-1">
                        <Crown className="w-3 h-3" />
                        HOST
                      </span>
                    )}
                  </div>
                  {myStatus && (
                    <span
                      className={`font-px text-[7.5px] px-2 py-0.5 border inline-flex items-center gap-1.5 ${myStatus.badgeCls}`}
                    >
                      <span className={`w-1.5 h-1.5 inline-block ${myStatus.dotCls}`} />
                      {myStatus.label}
                    </span>
                  )}
                </div>

                <div className="flex items-center gap-4">
                  <div
                    className={`w-16 h-20 shrink-0 flex items-center justify-center border-2 transition-colors ${
                      amIReady
                        ? 'border-[#15803d]/60 bg-[#f6fdf7]'
                        : 'border-[#7c2d12]/45 bg-[#fbf4e4]'
                    }`}
                  >
                    <WizardSprite playerIndex={0} className="w-14 h-20" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="font-px text-[12px] text-[#1f150d] truncate">
                      {myMember?.nickname ?? 'Scribe'}
                    </div>
                    <div
                      className={`text-[16px] mt-1 leading-snug ${
                        amIReady ? 'text-[#166534]' : 'text-[#5e4730]'
                      }`}
                    >
                      {twoPlayerStarting
                        ? 'Locked in — entering arena!'
                        : amIReady
                          ? twoPlayerOpponent
                            ? 'Ready! Waiting for opponent to ready up.'
                            : 'Ready! Match auto-starts when a 2nd player joins and readies.'
                          : 'Tap Mark Ready to lock in for this duel.'}
                    </div>
                  </div>
                </div>

                <div
                  className={`pt-2 border-t-2 flex items-center justify-between gap-2 transition-colors ${
                    amIReady ? 'border-[#b7dbc0]' : 'border-[#dfc3b1]'
                  }`}
                >
                  <span
                    className={`text-[15px] font-semibold ${
                      amIReady ? 'text-[#15803d]' : 'text-[#7c2d12]'
                    }`}
                  >
                    {amIReady ? 'Locked in & ready' : 'Not ready yet'}
                  </span>
                  <button
                    type="button"
                    disabled={amIBusy}
                    onClick={() => onToggleReady(!amIReady)}
                    className={`pixel-btn text-[8.5px] px-3.5 py-2 inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50 ${
                      amIReady
                        ? 'bg-[#b91c1c] hover:bg-[#991b1b] text-[#fff6e8] border-[#7f1d1d]'
                        : 'bg-[#166534] hover:bg-[#14532d] text-[#f5f0e1]'
                    }`}
                  >
                    {amIReady ? (
                      <>
                        <X className="w-3.5 h-3.5 shrink-0" />
                        <span>CANCEL</span>
                      </>
                    ) : (
                      <span>MARK READY</span>
                    )}
                  </button>
                </div>
              </div>

              {/* CENTER VS BADGE */}
              <div className="flex md:flex-col items-center justify-center gap-1.5 px-2 py-1 text-center">
                <span className="font-px text-[16px] sm:text-[18px] text-[#f4d18b] tracking-wider">
                  VS
                </span>
                <span className="font-px text-[6.5px] text-[#cbb89d] whitespace-nowrap">
                  {twoPlayerStarting
                    ? 'LOCKED!'
                    : !twoPlayerOpponent
                      ? 'OPEN SLOT'
                      : twoPlayerReadyCount === 2
                        ? 'LAUNCHING'
                        : 'AUTO-START'}
                </span>
              </div>

              {/* RIGHT CARD: AUTO-MATCHED OPPONENT */}
              <div
                className={`border-[3px] p-4 pixel-shadow-sm flex flex-col justify-between gap-3 transition-colors duration-200 ${
                  twoPlayerOpponent?.ready
                    ? 'border-[#15803d] bg-[#e9f5ec] ring-2 ring-[#16a34a]/35'
                    : 'border-[#1f4e45] bg-[#ebf2ef]'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span
                    className={`font-px text-[8px] px-2 py-0.5 text-[#f5f0e1] transition-colors ${
                      twoPlayerOpponent?.ready ? 'bg-[#15803d]' : 'bg-[#1f4e45]'
                    }`}
                  >
                    OPPONENT
                  </span>

                  {twoPlayerOpponent && twoPlayerOppStatus ? (
                    <span
                      className={`font-px text-[7.5px] px-2 py-0.5 border inline-flex items-center gap-1.5 ${twoPlayerOppStatus.badgeCls}`}
                    >
                      {twoPlayerOpponent.status === 'disconnected' ? (
                        <WifiOff className="w-3 h-3" />
                      ) : (
                        <span className={`w-1.5 h-1.5 inline-block ${twoPlayerOppStatus.dotCls}`} />
                      )}
                      {twoPlayerOppStatus.label}
                    </span>
                  ) : (
                    <span className="font-px text-[7.5px] px-2 py-0.5 border border-[#1f4e45] bg-[#fbf4e4] text-[#1f4e45]">
                      OPEN
                    </span>
                  )}
                </div>

                {twoPlayerOpponent ? (
                  <>
                    <div className="flex items-center gap-4">
                      <div
                        className={`w-16 h-20 shrink-0 flex items-center justify-center border-2 transition-colors ${
                          twoPlayerOpponent.ready
                            ? 'border-[#15803d]/60 bg-[#f6fdf7]'
                            : 'border-[#1f4e45]/45 bg-[#fbf4e4]'
                        }`}
                      >
                        <WizardSprite playerIndex={1} className="w-14 h-20" />
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5">
                          <span className="font-px text-[12px] text-[#1f150d] truncate">
                            {twoPlayerOpponent.nickname}
                          </span>
                          {twoPlayerOpponent.isHost && (
                            <Crown className="w-3.5 h-3.5 text-[#8c5214] shrink-0" />
                          )}
                        </div>
                        <div
                          className={`text-[16px] mt-1 leading-snug ${
                            twoPlayerOpponent.ready ? 'text-[#166534]' : 'text-[#334155]'
                          }`}
                        >
                          {twoPlayerOpponent.status === 'matching'
                            ? 'Locked in — entering arena!'
                            : twoPlayerOpponent.status === 'disconnected'
                              ? 'Connection lost — waiting for them to return.'
                              : twoPlayerOpponent.ready
                                ? 'Ready! Match begins as soon as both players are ready.'
                                : 'In the room — waiting for them to tap Ready.'}
                        </div>
                      </div>
                    </div>

                    <div
                      className={`pt-2 border-t-2 flex items-center justify-between gap-2 transition-colors ${
                        twoPlayerOpponent.ready ? 'border-[#b7dbc0]' : 'border-[#c2d4cd]'
                      }`}
                    >
                      <span
                        className={`text-[15px] font-semibold ${
                          twoPlayerOpponent.ready ? 'text-[#15803d]' : 'text-[#1f4e45]'
                        }`}
                      >
                        {twoPlayerOpponent.status === 'disconnected'
                          ? 'Reconnecting…'
                          : twoPlayerOpponent.ready
                            ? 'Locked in & ready'
                            : 'Waiting to ready up'}
                      </span>
                      {isHost && (
                        <button
                          type="button"
                          onClick={() => onKickMember(twoPlayerOpponent.memberId)}
                          className="font-px text-[7.5px] px-2.5 py-1.5 border-2 border-[#7f1d1d] bg-[#fdf1e8] hover:bg-[#fee2e2] text-[#991b1b] cursor-pointer"
                        >
                          KICK
                        </button>
                      )}
                    </div>
                  </>
                ) : (
                  <div className="flex-1 flex flex-col items-center justify-center text-center py-3 gap-2">
                    <div className="font-px text-[10px] text-[#1f4e45]">
                      WAITING FOR OPPONENT
                    </div>
                    <p className="text-[16px] text-[#475569] max-w-[260px]">
                      Share code <span className="font-bold text-[#1f150d]">{snapshot.code}</span>{' '}
                      or the invite link. Once both players ready up, the duel auto-starts!
                    </p>
                    <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => void copyText(snapshot.code, 'code')}
                        className="font-px text-[7.5px] px-2.5 py-1.5 border-2 border-[#1f4e45] bg-[#fbf4e4] hover:bg-[#e5f0ec] text-[#1f4e45] inline-flex items-center gap-1 cursor-pointer"
                      >
                        {copiedType === 'code' ? (
                          <Check className="w-3 h-3 text-[#15803d]" />
                        ) : (
                          <Copy className="w-3 h-3" />
                        )}
                        <span>{copiedType === 'code' ? 'Copied!' : 'Copy Code'}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => void copyText(inviteUrl, 'link')}
                        className="font-px text-[7.5px] px-2.5 py-1.5 border-2 border-[#1f4e45] bg-[#1f4e45] hover:bg-[#163a33] text-[#f5f0e1] inline-flex items-center gap-1 cursor-pointer"
                      >
                        {copiedType === 'link' ? (
                          <Check className="w-3 h-3 text-[#86efac]" />
                        ) : (
                          <Link2 className="w-3 h-3" />
                        )}
                        <span>{copiedType === 'link' ? 'Copied!' : 'Invite Link'}</span>
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>
        ) : (
          /* ══════════════ 4P+ FULL MULTI-PLAYER LOBBY UI ══════════════ */
          <>
            {/* Top 2 Duelist Cards: LEFT = YOU, RIGHT = RESERVED FOR LAST ACCEPTED OPPONENT */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {/* LEFT CARD: YOU (Warm Burnt Sienna on Parchment; green-tinted when Ready) */}
              <div
                className={`border-[3px] p-4 pixel-shadow-sm flex flex-col justify-between gap-3 transition-colors duration-200 ${
                  amIReady
                    ? 'border-[#15803d] bg-[#e9f5ec] ring-2 ring-[#16a34a]/35'
                    : 'border-[#7c2d12] bg-[#f8ede4]'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5">
                    <span
                      className={`font-px text-[8px] px-2 py-0.5 text-[#fff6e8] transition-colors ${
                        amIReady ? 'bg-[#15803d]' : 'bg-[#7c2d12]'
                      }`}
                    >
                      YOU
                    </span>
                    {isHost && (
                      <span className="font-px text-[7.5px] px-1.5 py-0.5 bg-[#201710] text-[#f4d18b] border border-[#c6984b] inline-flex items-center gap-1">
                        <Crown className="w-3 h-3" />
                        HOST
                      </span>
                    )}
                  </div>
                  {myStatus && (
                    <span
                      className={`font-px text-[7.5px] px-2 py-0.5 border inline-flex items-center gap-1.5 ${myStatus.badgeCls}`}
                    >
                      <span className={`w-1.5 h-1.5 inline-block ${myStatus.dotCls}`} />
                      {myStatus.label}
                    </span>
                  )}
                </div>

                <div className="flex items-center gap-4">
                  <div
                    className={`w-16 h-20 shrink-0 flex items-center justify-center border-2 transition-colors ${
                      amIReady
                        ? 'border-[#15803d]/60 bg-[#f6fdf7]'
                        : 'border-[#7c2d12]/45 bg-[#fbf4e4]'
                    }`}
                  >
                    <WizardSprite playerIndex={0} className="w-14 h-20" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="font-px text-[12px] text-[#1f150d] truncate">
                      {myMember?.nickname ?? 'Scribe'}
                    </div>
                    <div
                      className={`text-[16px] mt-1 leading-snug ${
                        amIReady ? 'text-[#166534]' : 'text-[#5e4730]'
                      }`}
                    >
                      {myMember?.status === 'matching'
                        ? `Match starting vs ${myMember.activeOpponentName ?? 'opponent'}!`
                        : amIReady
                          ? 'Ready — other members can challenge you, or challenge a Ready player below.'
                          : 'Not Ready — toggle Ready so others can challenge you to a duel.'}
                    </div>
                  </div>
                </div>

                {/* Ready Toggle Right on Your Card */}
                <div
                  className={`pt-2 border-t-2 flex items-center justify-between gap-2 transition-colors ${
                    amIReady ? 'border-[#b7dbc0]' : 'border-[#dfc3b1]'
                  }`}
                >
                  <span
                    className={`text-[15px] font-semibold ${
                      amIReady ? 'text-[#15803d]' : 'text-[#7c2d12]'
                    }`}
                  >
                    {amIReady ? 'Open for challenges' : 'Sitting out'}
                  </span>
                  <button
                    type="button"
                    disabled={amIBusy}
                    onClick={() => onToggleReady(!amIReady)}
                    className={`pixel-btn text-[8.5px] px-3.5 py-2 inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50 ${
                      amIReady
                        ? 'bg-[#b91c1c] hover:bg-[#991b1b] text-[#fff6e8] border-[#7f1d1d]'
                        : 'bg-[#166534] hover:bg-[#14532d] text-[#f5f0e1]'
                    }`}
                  >
                    {amIReady ? (
                      <>
                        <X className="w-3.5 h-3.5 shrink-0" />
                        <span>CANCEL</span>
                      </>
                    ) : (
                      <span>MARK READY</span>
                    )}
                  </button>
                </div>
              </div>

              {/* RIGHT CARD: RESERVED FOR WHOEVER ACCEPTED YOUR CHALLENGE LAST (Jewel Teal; green-tinted when Ready) */}
              <div
                className={`border-[3px] p-4 pixel-shadow-sm flex flex-col justify-between gap-3 transition-colors duration-200 ${
                  pairedMember?.ready
                    ? 'border-[#15803d] bg-[#e9f5ec] ring-2 ring-[#16a34a]/35'
                    : 'border-[#1f4e45] bg-[#ebf2ef]'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span
                    className={`font-px text-[8px] px-2 py-0.5 text-[#f5f0e1] transition-colors ${
                      pairedMember?.ready ? 'bg-[#15803d]' : 'bg-[#1f4e45]'
                    }`}
                  >
                    {pairedMember ? 'LAST DUEL PARTNER' : 'OPPONENT SLOT'}
                  </span>

                  {pairedMember && pairedStatus ? (
                    <span
                      className={`font-px text-[7.5px] px-2 py-0.5 border inline-flex items-center gap-1.5 ${pairedStatus.badgeCls}`}
                    >
                      {pairedMember.status === 'disconnected' ? (
                        <WifiOff className="w-3 h-3" />
                      ) : (
                        <span className={`w-1.5 h-1.5 inline-block ${pairedStatus.dotCls}`} />
                      )}
                      {pairedStatus.label}
                    </span>
                  ) : snapshot.lastPairedNickname ? (
                    <span className="font-px text-[7.5px] px-2 py-0.5 border border-[#8b7257] bg-[#efe0c2] text-[#5e4730]">
                      LEFT ROOM
                    </span>
                  ) : (
                    <span className="font-px text-[7.5px] px-2 py-0.5 border border-[#1f4e45] bg-[#fbf4e4] text-[#1f4e45]">
                      RESERVED
                    </span>
                  )}
                </div>

                {pairedMember ? (
                  <>
                    <div className="flex items-center gap-4">
                      <div
                        className={`w-16 h-20 shrink-0 flex items-center justify-center border-2 transition-colors ${
                          pairedMember.ready
                            ? 'border-[#15803d]/60 bg-[#f6fdf7]'
                            : 'border-[#1f4e45]/45 bg-[#fbf4e4]'
                        }`}
                      >
                        <WizardSprite playerIndex={1} className="w-14 h-20" />
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5">
                          <span className="font-px text-[12px] text-[#1f150d] truncate">
                            {pairedMember.nickname}
                          </span>
                          {pairedMember.isHost && (
                            <Crown className="w-3.5 h-3.5 text-[#8c5214] shrink-0" />
                          )}
                        </div>
                        <div
                          className={`text-[16px] mt-1 leading-snug ${
                            pairedMember.ready ? 'text-[#166534]' : 'text-[#334155]'
                          }`}
                        >
                          {pairedMember.status === 'in-battle'
                            ? `Currently in battle${pairedMember.activeOpponentName ? ` vs ${pairedMember.activeOpponentName}` : ''}.`
                            : pairedMember.status === 'matching'
                              ? `Starting match${pairedMember.activeOpponentName ? ` vs ${pairedMember.activeOpponentName}` : ''}…`
                              : pairedMember.status === 'ready'
                                ? 'Ready in the room — available for a rematch!'
                                : pairedMember.status === 'disconnected'
                                  ? 'Connection lost — waiting for them to return.'
                                  : 'In the room lobby (not marked Ready yet).'}
                        </div>
                      </div>
                    </div>

                    <div
                      className={`pt-2 border-t-2 flex items-center justify-between gap-2 transition-colors ${
                        pairedMember.ready ? 'border-[#b7dbc0]' : 'border-[#c2d4cd]'
                      }`}
                    >
                      <span
                        className={`text-[15px] font-semibold ${
                          pairedMember.ready ? 'text-[#15803d]' : 'text-[#1f4e45]'
                        }`}
                      >
                        {outgoingToPaired
                          ? 'Waiting for response…'
                          : incomingFromPaired
                            ? 'Sent you a challenge!'
                            : pairedStatus?.detail ?? 'Current status live'}
                      </span>
                      {incomingFromPaired ? (
                        <button
                          type="button"
                          onClick={() => onRespondChallenge(incomingFromPaired.challengeId, true)}
                          className="pixel-btn bg-[#166534] hover:bg-[#14532d] text-[#f5f0e1] text-[8px] px-3 py-2 inline-flex items-center gap-1.5 cursor-pointer"
                        >
                          <Check className="w-3.5 h-3.5" />
                          <span>ACCEPT</span>
                        </button>
                      ) : outgoingToPaired && snapshot.outgoingChallenge ? (
                        <button
                          type="button"
                          onClick={() => onCancelChallenge(snapshot.outgoingChallenge!.challengeId)}
                          className="font-px text-[8px] px-3 py-2 border-2 border-[#7f1d1d] bg-[#b91c1c] hover:bg-[#991b1b] text-[#fff6e8] inline-flex items-center gap-1 cursor-pointer"
                        >
                          <X className="w-3.5 h-3.5" />
                          <span>CANCEL</span>
                        </button>
                      ) : (
                        <button
                          type="button"
                          disabled={!canChallengePaired}
                          onClick={() => onChallengeMember(pairedMember.memberId)}
                          className="pixel-btn bg-[#14100c] hover:bg-[#2a1f15] text-[#f3e8d6] text-[8px] px-3 py-2 inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-45"
                        >
                          <Swords className="w-3.5 h-3.5" />
                          <span>REMATCH</span>
                        </button>
                      )}
                    </div>
                  </>
                ) : (
                  <div className="flex-1 flex flex-col items-center justify-center text-center py-3 gap-1.5">
                    {snapshot.lastPairedNickname ? (
                      <>
                        <div className="font-px text-[10px] text-[#5e4730]">
                          {snapshot.lastPairedNickname} LEFT THE ROOM
                        </div>
                        <p className="text-[16px] text-[#5e4730] max-w-[280px]">
                          Challenge any Ready member in the roster below to lock in a new rival here.
                        </p>
                      </>
                    ) : (
                      <>
                        <div className="font-px text-[10px] text-[#1f4e45]">
                          RESERVED FOR CHALLENGER
                        </div>
                        <p className="text-[16px] text-[#475569] max-w-[290px]">
                          Whoever accepts your challenge last locks into this slot with live status
                          tracking.
                        </p>
                      </>
                    )}
                  </div>
                )}
              </div>
            </div>

            {/* Multi-Member Roster + Animated VS Pairing Showcase */}
            <RoomMemberList
              members={members}
              maxPlayers={settings.maxPlayers}
              myMemberId={snapshot.myMemberId}
              isHost={isHost}
              lastPairedMemberId={snapshot.lastPairedMemberId}
              activePairings={snapshot.activePairings}
              incomingChallenges={snapshot.incomingChallenges}
              outgoingChallenge={snapshot.outgoingChallenge}
              onChallengeMember={onChallengeMember}
              onCancelChallenge={onCancelChallenge}
              onAcceptChallenge={(cid) => onRespondChallenge(cid, true)}
              onKickMember={onKickMember}
            />
          </>
        )}

        {/* Room Rules Panel */}
        <section
          className={`border-[3px] p-4 pixel-shadow space-y-3 transition-colors ${
            rulesLocked
              ? 'border-[#7a6349] bg-[#e5d5b6]'
              : 'border-[#8b7257] bg-[#efe0c2]'
          }`}
        >
          <div className="flex flex-wrap items-center justify-between gap-2 border-b-2 border-[#c4aa88] pb-2">
            <h2 className="font-px text-[10px] sm:text-[11px] text-[#1f150d] flex items-center gap-2">
              {rulesLocked ? (
                <Lock className="w-4 h-4 text-[#7c2d12]" />
              ) : (
                <Settings className="w-4 h-4 text-[#4f3a26]" />
              )}
              ROOM RULES {rulesLocked ? '(LOCKED)' : '(HOST CONTROLS)'}
            </h2>
            {rulesLocked && (
              <span className="font-px text-[7.5px] px-2 py-0.5 bg-[#201710] text-[#f4d18b] border-2 border-[#c6984b] inline-flex items-center gap-1">
                <Lock className="w-3 h-3" />
                {isHost ? 'RECONNECTING' : 'HOST ONLY'}
              </span>
            )}
          </div>

          {rulesLocked && (
            <div className="border-2 border-dashed border-[#8b7257] bg-[#efe2c8] px-3 py-1.5 text-[15px] text-[#5e4730] flex items-center gap-2">
              <Lock className="w-3.5 h-3.5 shrink-0 text-[#7c2d12]" />
              <span>
                {isHost
                  ? 'Connection interrupted — settings are temporarily locked.'
                  : 'Settings are locked — only the room host can change match rules.'}
              </span>
            </div>
          )}

          {rulesErrorMessage && (
            <div className="border-2 border-[#7f1d1d] bg-[#fee2e2] px-3 py-1.5 text-[15px] text-[#7f1d1d]">
              {rulesErrorMessage}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            {/* Room Capacity */}
            <div className="space-y-1.5">
              <div className="font-px text-[8px] text-[#5e4730]">ROOM CAPACITY</div>
              <div className="flex flex-wrap gap-1.5">
                {([2, 4, 6, 8] as RoomMaxPlayers[]).map((cap) => {
                  const tooSmall = cap < members.length;
                  const active = settings.maxPlayers === cap;
                  return (
                    <button
                      key={cap}
                      type="button"
                      disabled={rulesLocked || tooSmall}
                      onClick={() => onUpdateSettings({ maxPlayers: cap })}
                      title={
                        rulesLocked
                          ? isHost
                            ? 'Reconnecting — settings temporarily locked'
                            : 'Locked — only the host can change room capacity'
                          : tooSmall
                            ? `Room already has ${members.length} members`
                            : `Allow up to ${cap} members`
                      }
                      className={`font-px text-[8px] px-2.5 py-1.5 inline-flex items-center gap-1 ${ruleBtnClass(
                        active,
                        tooSmall,
                      )}`}
                    >
                      {rulesLocked && active && <Lock className="w-2.5 h-2.5 shrink-0" />}
                      <span>{cap}P</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Privacy */}
            <div className="space-y-1.5">
              <div className="font-px text-[8px] text-[#5e4730]">ROOM VISIBILITY</div>
              <div className="flex gap-1.5">
                {(['public', 'private'] as const).map((p) => {
                  const active = settings.privacy === p;
                  return (
                    <button
                      key={p}
                      type="button"
                      disabled={rulesLocked}
                      onClick={() => onUpdateSettings({ privacy: p })}
                      className={`flex-1 font-px text-[8px] py-1.5 px-2 inline-flex items-center justify-center gap-1 ${ruleBtnClass(
                        active,
                      )}`}
                    >
                      {rulesLocked && active && <Lock className="w-2.5 h-2.5 shrink-0" />}
                      <span>{p.toUpperCase()}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Max HP */}
            <div className="space-y-1.5">
              <div className="font-px text-[8px] text-[#5e4730]">STARTING HP</div>
              <div className="flex gap-1.5">
                {([60, 100, 150] as const).map((hp) => {
                  const active = settings.maxHp === hp;
                  return (
                    <button
                      key={hp}
                      type="button"
                      disabled={rulesLocked}
                      onClick={() => onUpdateSettings({ maxHp: hp })}
                      className={`flex-1 font-px text-[8px] py-1.5 px-2 inline-flex items-center justify-center gap-1 ${ruleBtnClass(
                        active,
                      )}`}
                    >
                      {rulesLocked && active && <Lock className="w-2.5 h-2.5 shrink-0" />}
                      <span>{hp} HP</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Cast Time */}
            <div className="space-y-1.5">
              <div className="font-px text-[8px] text-[#5e4730]">
                CAST TIME ({getTimeBracketStunMultiplier(settings.castTimeSec)}× STUN)
              </div>
              <div className="flex flex-wrap gap-1.5">
                {([15, 20, 30, 45, 60] as const).map((sec) => {
                  const activeCast = ([15, 20, 30, 45, 60] as readonly number[]).includes(
                    settings.castTimeSec,
                  )
                    ? settings.castTimeSec
                    : 30;
                  const active = activeCast === sec;
                  return (
                    <button
                      key={sec}
                      type="button"
                      disabled={rulesLocked}
                      onClick={() => onUpdateSettings({ castTimeSec: sec })}
                      className={`font-px text-[8px] px-2.5 py-1.5 inline-flex items-center gap-1 ${ruleBtnClass(
                        active,
                      )}`}
                    >
                      {rulesLocked && active && <Lock className="w-2.5 h-2.5 shrink-0" />}
                      <span>{sec}s</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Counter Response Time */}
            <div className="space-y-1.5">
              <div className="font-px text-[8px] text-[#5e4730]">COUNTER RESPONSE (DECIDE)</div>
              <div className="flex flex-wrap gap-1.5">
                {([5, 6, 7, 8, 9, 10] as const).map((sec) => {
                  const activeResponse = ([5, 6, 7, 8, 9, 10] as readonly number[]).includes(
                    settings.reactionWindowSec,
                  )
                    ? settings.reactionWindowSec
                    : 5;
                  const active = activeResponse === sec;
                  return (
                    <button
                      key={sec}
                      type="button"
                      disabled={rulesLocked}
                      onClick={() => onUpdateSettings({ reactionWindowSec: sec })}
                      className={`font-px text-[8px] px-2.5 py-1.5 inline-flex items-center gap-1 ${ruleBtnClass(
                        active,
                      )}`}
                    >
                      {rulesLocked && active && <Lock className="w-2.5 h-2.5 shrink-0" />}
                      <span>{sec}s</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Counter Draw Time */}
            <div className="space-y-1.5">
              <div className="font-px text-[8px] text-[#5e4730]">COUNTER DRAW TIME</div>
              <div className="flex flex-wrap gap-1.5">
                {([15, 20, 30, 45] as const).map((sec) => {
                  const activeCounter = ([15, 20, 30, 45] as readonly number[]).includes(
                    settings.counterTimeSec,
                  )
                    ? settings.counterTimeSec
                    : 20;
                  const active = activeCounter === sec;
                  return (
                    <button
                      key={sec}
                      type="button"
                      disabled={rulesLocked}
                      onClick={() => onUpdateSettings({ counterTimeSec: sec })}
                      className={`font-px text-[8px] px-2.5 py-1.5 inline-flex items-center gap-1 ${ruleBtnClass(
                        active,
                      )}`}
                    >
                      {rulesLocked && active && <Lock className="w-2.5 h-2.5 shrink-0" />}
                      <span>{sec}s</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Quick Stamps Mode */}
            <div className="space-y-1.5 sm:col-span-2">
              <div className="font-px text-[8px] text-[#5e4730]">QUICK STAMPS</div>
              <div className="flex flex-wrap gap-1.5">
                {(
                  [
                    { value: 'stamp', label: 'Stamp (Auto-Draw)' },
                    { value: 'preview', label: 'Guide (Trace Preview)' },
                    { value: 'none', label: 'Off (Pure Freehand)' },
                  ] as const
                ).map((opt) => {
                  const active = (settings.stampMode ?? 'stamp') === opt.value;
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      disabled={rulesLocked}
                      onClick={() => onUpdateSettings({ stampMode: opt.value })}
                      className={`font-px text-[7.5px] px-2.5 py-1.5 inline-flex items-center gap-1 ${ruleBtnClass(
                        active,
                      )}`}
                    >
                      {rulesLocked && active && <Lock className="w-2.5 h-2.5 shrink-0" />}
                      <span>{opt.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Arena Sky / Time of Day */}
            <div className="space-y-1.5 sm:col-span-2">
              <div className="font-px text-[8px] text-[#5e4730]">ARENA SKY</div>
              <div className="flex flex-wrap gap-1.5">
                {(
                  [
                    { value: 'day', label: 'Day (Sunny)' },
                    { value: 'night', label: 'Night (Lit Runway)' },
                    { value: 'random', label: 'Alternate' },
                  ] as const
                ).map((opt) => {
                  const active = (settings.arenaTimeOfDay ?? 'random') === opt.value;
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      disabled={rulesLocked}
                      onClick={() => onUpdateSettings({ arenaTimeOfDay: opt.value })}
                      className={`font-px text-[7.5px] px-2.5 py-1.5 inline-flex items-center gap-1 ${ruleBtnClass(
                        active,
                      )}`}
                    >
                      {rulesLocked && active && <Lock className="w-2.5 h-2.5 shrink-0" />}
                      <span>{opt.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        </section>
      </main>
    </div>
  );
};
