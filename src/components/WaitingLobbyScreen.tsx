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
  const myStatus = myMember ? getMemberStatusPresentation(myMember) : null;
  const pairedStatus = pairedMember ? getMemberStatusPresentation(pairedMember) : null;
  const amIBusy = Boolean(
    myMember && (myMember.status === 'matching' || myMember.status === 'in-battle'),
  );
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
      ? `${window.location.origin}${window.location.pathname}?room=${snapshot.code}`
      : `?room=${snapshot.code}`;

  return (
    <div className="min-h-[100dvh] w-full bg-[#f4f4f5] text-[#111] flex flex-col">
      {/* Incoming Duel Challenge Popup */}
      <ChallengePopupModal
        challenge={activeIncomingChallenge}
        settings={settings}
        onAccept={(cid) => onRespondChallenge(cid, true)}
        onDecline={(cid) => onRespondChallenge(cid, false)}
      />

      {/* Split P1/P2 Top Bar */}
      <div aria-hidden="true" className="w-full h-1.5 flex shrink-0">
        <div className="w-1/2 h-full bg-[#d62828]" />
        <div className="w-1/2 h-full bg-[#1d4ed8]" />
      </div>

      {/* Header */}
      <header className="w-full border-b-[3px] border-[#111] bg-white px-3 sm:px-5 py-2.5 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={onLeaveLobby}
            className="font-px text-[8px] px-2.5 py-2 border-[3px] border-[#111] bg-white hover:bg-[#fef2f2] text-[#991b1b] pixel-shadow-sm inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>Leave Room</span>
          </button>
          <div>
            <div className="flex items-center gap-2">
              <span className="font-px text-[12px] sm:text-[14px] text-[#111] tracking-[0.14em]">
                ROOM {snapshot.code}
              </span>
              <span className="font-px text-[7.5px] px-1.5 py-0.5 border-2 border-[#111] bg-[#fafafa] text-[#333] inline-flex items-center gap-1">
                {settings.privacy === 'public' ? (
                  <>
                    <Globe className="w-3 h-3 text-[#15803d]" /> PUBLIC
                  </>
                ) : (
                  <>
                    <Lock className="w-3 h-3 text-[#1d4ed8]" /> PRIVATE
                  </>
                )}
              </span>
              <span className="hidden sm:inline-flex font-px text-[7.5px] px-1.5 py-0.5 border-2 border-[#111] bg-[#eff6ff] text-[#1d4ed8] tabular-nums">
                {members.length}/{settings.maxPlayers} PLAYERS
              </span>
            </div>
            <div className="text-[15px] text-[#555] flex items-center gap-1.5 mt-0.5">
              {connectionState === 'connected' ? (
                <>
                  <Wifi className="w-3.5 h-3.5 text-[#15803d]" />
                  <span>Connected · Challenge any Ready member below</span>
                </>
              ) : (
                <>
                  <WifiOff className="w-3.5 h-3.5 text-[#b45309]" />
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
            className="font-px text-[8px] px-2.5 py-2 border-2 border-[#111] bg-[#fafafa] hover:bg-[#eff6ff] text-[#111] inline-flex items-center gap-1.5 cursor-pointer"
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
            className="font-px text-[8px] px-2.5 py-2 border-2 border-[#111] bg-[#111] hover:bg-[#1d4ed8] text-white inline-flex items-center gap-1.5 cursor-pointer"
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
          <div className="border-[3px] border-[#1d4ed8] bg-[#eff6ff] px-3.5 py-2 text-[18px] text-[#1e3a8a]">
            {noticeMessage}
          </div>
        )}

        {/* Top 2 Duelist Cards: LEFT = YOU, RIGHT = RESERVED FOR LAST ACCEPTED OPPONENT */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {/* LEFT CARD: YOU (Crimson) */}
          <div className="border-[3px] border-[#b91c1c] bg-[#fff5f5] p-4 pixel-shadow-red-sm flex flex-col justify-between gap-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                <span className="font-px text-[8px] px-2 py-0.5 bg-[#d62828] text-white">
                  YOU
                </span>
                {isHost && (
                  <span className="font-px text-[7.5px] px-1.5 py-0.5 bg-[#111] text-[#fde047] inline-flex items-center gap-1">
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
              <div className="w-16 h-20 shrink-0 flex items-center justify-center">
                <WizardSprite playerIndex={0} className="w-14 h-20" />
              </div>
              <div className="min-w-0 flex-1">
                <div className="font-px text-[12px] text-[#111] truncate">
                  {myMember?.nickname ?? 'Scribe'}
                </div>
                <div className="text-[16px] text-[#555] mt-1 leading-snug">
                  {myMember?.status === 'matching'
                    ? `Match starting vs ${myMember.activeOpponentName ?? 'opponent'}!`
                    : myMember?.ready
                      ? 'Ready — other members can challenge you, or challenge a Ready player below.'
                      : 'Not Ready — toggle Ready so others can challenge you to a duel.'}
                </div>
              </div>
            </div>

            {/* Ready Toggle Right on Your Card */}
            <div className="pt-1 border-t-2 border-[#fecaca] flex items-center justify-between gap-2">
              <span className="text-[15px] text-[#7f1d1d]">
                {myMember?.ready ? 'Open for challenges' : 'Sitting out'}
              </span>
              <button
                type="button"
                disabled={amIBusy}
                onClick={() => onToggleReady(!myMember?.ready)}
                className={`pixel-btn text-[8.5px] px-3.5 py-2 cursor-pointer disabled:opacity-50 ${
                  myMember?.ready
                    ? 'bg-white hover:bg-[#fee2e2] text-[#991b1b] border-[#991b1b]'
                    : 'bg-[#15803d] hover:bg-[#166534] text-white'
                }`}
              >
                {myMember?.ready ? 'SET NOT READY' : 'MARK READY'}
              </button>
            </div>
          </div>

          {/* RIGHT CARD: RESERVED FOR WHOEVER ACCEPTED YOUR CHALLENGE LAST (Cobalt) */}
          <div className="border-[3px] border-[#1d4ed8] bg-[#eff6ff] p-4 pixel-shadow-blue-sm flex flex-col justify-between gap-3">
            <div className="flex items-center justify-between gap-2">
              <span className="font-px text-[8px] px-2 py-0.5 bg-[#1d4ed8] text-white">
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
                <span className="font-px text-[7.5px] px-2 py-0.5 border border-[#71717a] bg-[#f4f4f5] text-[#52525b]">
                  LEFT ROOM
                </span>
              ) : (
                <span className="font-px text-[7.5px] px-2 py-0.5 border border-[#93c5fd] bg-white text-[#1d4ed8]">
                  RESERVED
                </span>
              )}
            </div>

            {pairedMember ? (
              <>
                <div className="flex items-center gap-4">
                  <div className="w-16 h-20 shrink-0 flex items-center justify-center">
                    <WizardSprite playerIndex={1} className="w-14 h-20" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5">
                      <span className="font-px text-[12px] text-[#111] truncate">
                        {pairedMember.nickname}
                      </span>
                      {pairedMember.isHost && (
                        <Crown className="w-3.5 h-3.5 text-[#b45309] shrink-0" />
                      )}
                    </div>
                    <div className="text-[16px] text-[#334155] mt-1 leading-snug">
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

                <div className="pt-1 border-t-2 border-[#bfdbfe] flex items-center justify-between gap-2">
                  <span className="text-[15px] text-[#1e3a8a]">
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
                      className="pixel-btn bg-[#15803d] hover:bg-[#166534] text-white text-[8px] px-3 py-2 inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <Check className="w-3.5 h-3.5" />
                      <span>ACCEPT</span>
                    </button>
                  ) : outgoingToPaired && snapshot.outgoingChallenge ? (
                    <button
                      type="button"
                      onClick={() => onCancelChallenge(snapshot.outgoingChallenge!.challengeId)}
                      className="font-px text-[8px] px-3 py-2 border-2 border-[#1d4ed8] bg-white hover:bg-[#fee2e2] text-[#1d4ed8] inline-flex items-center gap-1 cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" />
                      <span>CANCEL</span>
                    </button>
                  ) : (
                    <button
                      type="button"
                      disabled={!canChallengePaired}
                      onClick={() => onChallengeMember(pairedMember.memberId)}
                      className="pixel-btn bg-[#1d4ed8] hover:bg-[#1e40af] text-white text-[8px] px-3 py-2 inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-45"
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
                    <div className="font-px text-[10px] text-[#475569]">
                      {snapshot.lastPairedNickname} LEFT THE ROOM
                    </div>
                    <p className="text-[16px] text-[#64748b] max-w-[280px]">
                      Challenge any Ready member in the roster below to lock in a new rival here.
                    </p>
                  </>
                ) : (
                  <>
                    <div className="font-px text-[10px] text-[#1d4ed8]">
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

        {/* Room Rules Panel */}
        <section className="border-[3px] border-[#111] bg-white p-4 pixel-shadow space-y-3">
          <div className="flex items-center justify-between border-b-2 border-[#e5e5e5] pb-2">
            <h2 className="font-px text-[10px] sm:text-[11px] text-[#111] flex items-center gap-2">
              <Settings className="w-4 h-4 text-[#d62828]" />
              ROOM RULES {isHost ? '(HOST CONTROLS)' : '(HOST CONTROLLED)'}
            </h2>
            {!isHost && (
              <span className="text-[15px] text-[#666]">Only the host can edit rules</span>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            {/* Room Capacity */}
            <div className="space-y-1.5">
              <div className="font-px text-[8px] text-[#555]">ROOM CAPACITY</div>
              <div className="flex flex-wrap gap-1.5">
                {([2, 4, 6, 8] as RoomMaxPlayers[]).map((cap) => {
                  const tooSmall = cap < members.length;
                  return (
                    <button
                      key={cap}
                      type="button"
                      disabled={!isHost || tooSmall}
                      onClick={() => onUpdateSettings({ maxPlayers: cap })}
                      title={
                        tooSmall
                          ? `Room already has ${members.length} members`
                          : `Allow up to ${cap} members`
                      }
                      className={`font-px text-[8px] px-2.5 py-1.5 border-2 border-[#111] cursor-pointer disabled:cursor-default ${
                        settings.maxPlayers === cap
                          ? 'bg-[#111] text-white'
                          : 'bg-white text-[#111] disabled:opacity-45'
                      }`}
                    >
                      {cap}P
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Privacy */}
            <div className="space-y-1.5">
              <div className="font-px text-[8px] text-[#555]">ROOM VISIBILITY</div>
              <div className="flex gap-1.5">
                {(['public', 'private'] as const).map((p) => (
                  <button
                    key={p}
                    type="button"
                    disabled={!isHost}
                    onClick={() => onUpdateSettings({ privacy: p })}
                    className={`flex-1 font-px text-[8px] py-1.5 px-2 border-2 border-[#111] cursor-pointer disabled:cursor-default ${
                      settings.privacy === p
                        ? 'bg-[#111] text-white'
                        : 'bg-white text-[#111] disabled:opacity-60'
                    }`}
                  >
                    {p.toUpperCase()}
                  </button>
                ))}
              </div>
            </div>

            {/* Max HP */}
            <div className="space-y-1.5">
              <div className="font-px text-[8px] text-[#555]">STARTING HP</div>
              <div className="flex gap-1.5">
                {([60, 100, 150] as const).map((hp) => (
                  <button
                    key={hp}
                    type="button"
                    disabled={!isHost}
                    onClick={() => onUpdateSettings({ maxHp: hp })}
                    className={`flex-1 font-px text-[8px] py-1.5 px-2 border-2 border-[#111] cursor-pointer disabled:cursor-default ${
                      settings.maxHp === hp
                        ? 'bg-[#d62828] text-white'
                        : 'bg-white text-[#111] disabled:opacity-60'
                    }`}
                  >
                    {hp} HP
                  </button>
                ))}
              </div>
            </div>

            {/* Cast Time */}
            <div className="space-y-1.5">
              <div className="font-px text-[8px] text-[#555]">
                CAST TIMER ({getTimeBracketStunMultiplier(settings.castTimeSec)}× STUN)
              </div>
              <div className="flex flex-wrap gap-1.5">
                {([15, 20, 30, 45, 60] as const).map((sec) => (
                  <button
                    key={sec}
                    type="button"
                    disabled={!isHost}
                    onClick={() => onUpdateSettings({ castTimeSec: sec })}
                    className={`font-px text-[8px] px-2.5 py-1.5 border-2 border-[#111] cursor-pointer disabled:cursor-default ${
                      settings.castTimeSec === sec
                        ? 'bg-[#1d4ed8] text-white'
                        : 'bg-white text-[#111] disabled:opacity-60'
                    }`}
                  >
                    {sec}s
                  </button>
                ))}
              </div>
            </div>

            {/* Counter Time */}
            <div className="space-y-1.5">
              <div className="font-px text-[8px] text-[#555]">COUNTER DRAW TIME</div>
              <div className="flex flex-wrap gap-1.5">
                {([10, 15, 20, 30] as const).map((sec) => (
                  <button
                    key={sec}
                    type="button"
                    disabled={!isHost}
                    onClick={() => onUpdateSettings({ counterTimeSec: sec })}
                    className={`font-px text-[8px] px-2.5 py-1.5 border-2 border-[#111] cursor-pointer disabled:cursor-default ${
                      settings.counterTimeSec === sec
                        ? 'bg-[#111] text-white'
                        : 'bg-white text-[#111] disabled:opacity-60'
                    }`}
                  >
                    {sec}s
                  </button>
                ))}
              </div>
            </div>

            {/* Reaction Window */}
            <div className="space-y-1.5">
              <div className="font-px text-[8px] text-[#555]">REACTION WINDOW</div>
              <div className="flex gap-1.5">
                {([10, 15, 20] as const).map((sec) => (
                  <button
                    key={sec}
                    type="button"
                    disabled={!isHost}
                    onClick={() => onUpdateSettings({ reactionWindowSec: sec })}
                    className={`flex-1 font-px text-[8px] py-1.5 px-2 border-2 border-[#111] cursor-pointer disabled:cursor-default ${
                      settings.reactionWindowSec === sec
                        ? 'bg-[#111] text-white'
                        : 'bg-white text-[#111] disabled:opacity-60'
                    }`}
                  >
                    {sec}s
                  </button>
                ))}
              </div>
            </div>

            {/* Quick Stamps Mode */}
            <div className="space-y-1.5 sm:col-span-2">
              <div className="font-px text-[8px] text-[#555]">QUICK STAMPS</div>
              <div className="flex flex-wrap gap-1.5">
                {(
                  [
                    { value: 'stamp', label: 'Stamp (Auto-Draw)' },
                    { value: 'preview', label: 'Guide (Trace Preview)' },
                    { value: 'none', label: 'Off (Pure Freehand)' },
                  ] as const
                ).map((opt) => (
                  <button
                    key={opt.value}
                    type="button"
                    disabled={!isHost}
                    onClick={() => onUpdateSettings({ stampMode: opt.value })}
                    className={`font-px text-[7.5px] px-2.5 py-1.5 border-2 border-[#111] cursor-pointer disabled:cursor-default ${
                      (settings.stampMode ?? 'stamp') === opt.value
                        ? 'bg-[#111] text-white'
                        : 'bg-white text-[#111] disabled:opacity-60'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>
          </div>
        </section>
      </main>
    </div>
  );
};
