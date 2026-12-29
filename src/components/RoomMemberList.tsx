import React from 'react';
import { Check, Crown, Swords, UserX, Users, WifiOff, X } from 'lucide-react';
import type {
  RoomChallengeSummary,
  RoomMatchPairing,
  RoomMemberSummary,
} from '../engine/multiplayerTypes';
import { WizardSprite } from './PixelIcons';

interface RoomMemberListProps {
  members: RoomMemberSummary[];
  maxPlayers: number;
  myMemberId: string;
  isHost: boolean;
  lastPairedMemberId: string | null;
  activePairings: RoomMatchPairing[];
  incomingChallenges: RoomChallengeSummary[];
  outgoingChallenge: RoomChallengeSummary | null;
  onChallengeMember: (targetMemberId: string) => void;
  onCancelChallenge: (challengeId: string) => void;
  onAcceptChallenge: (challengeId: string) => void;
  onKickMember: (targetMemberId: string) => void;
}

export function getMemberStatusPresentation(member: RoomMemberSummary): {
  label: string;
  detail?: string;
  dotCls: string;
  badgeCls: string;
} {
  switch (member.status) {
    case 'matching':
      return {
        label: 'MATCH STARTING',
        detail: member.activeOpponentName ? `vs ${member.activeOpponentName}` : undefined,
        dotCls: 'bg-[#f59e0b] animate-pulse',
        badgeCls: 'border-[#b45309] bg-[#fef3c7] text-[#92400e]',
      };
    case 'in-battle':
      return {
        label: 'IN BATTLE',
        detail: member.activeOpponentName ? `vs ${member.activeOpponentName}` : undefined,
        dotCls: 'bg-[#d62828]',
        badgeCls: 'border-[#991b1b] bg-[#fee2e2] text-[#991b1b]',
      };
    case 'ready':
      return {
        label: 'READY',
        dotCls: 'bg-[#16a34a]',
        badgeCls: 'border-[#15803d] bg-[#dcfce7] text-[#15803d]',
      };
    case 'disconnected':
      return {
        label: 'OFFLINE',
        dotCls: 'bg-[#a1a1aa]',
        badgeCls: 'border-[#71717a] bg-[#f4f4f5] text-[#52525b]',
      };
    default:
      return {
        label: 'IN LOBBY',
        dotCls: 'bg-[#8b7257]',
        badgeCls: 'border-[#8b7257] bg-[#efe0c2] text-[#5e4730]',
      };
  }
}

export const RoomMemberList: React.FC<RoomMemberListProps> = ({
  members,
  maxPlayers,
  myMemberId,
  isHost,
  lastPairedMemberId,
  activePairings,
  incomingChallenges,
  outgoingChallenge,
  onChallengeMember,
  onCancelChallenge,
  onAcceptChallenge,
  onKickMember,
}) => {
  const myMember = members.find((m) => m.memberId === myMemberId) ?? null;
  const amIBusy = Boolean(
    myMember && (myMember.status === 'matching' || myMember.status === 'in-battle'),
  );

  // Members currently shown inside an animated pairing card (starting or active battle)
  const pairedIds = new Set<string>();
  for (const p of activePairings) {
    pairedIds.add(p.p0Id);
    pairedIds.add(p.p1Id);
  }

  const lobbyMembers = members.filter((m) => !pairedIds.has(m.memberId));
  const readyCount = members.filter((m) => m.status === 'ready').length;

  return (
    <section className="border-[3px] border-[#8b7257] bg-[#efe0c2] p-3.5 sm:p-4 pixel-shadow space-y-3">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b-2 border-[#c4aa88] pb-2">
        <h2 className="font-px text-[10px] sm:text-[11px] text-[#1f150d] flex items-center gap-2">
          <Users className="w-4 h-4 text-[#1d4ed8]" />
          <span>
            ROOM MEMBERS ({members.length}/{maxPlayers})
          </span>
        </h2>
        <div className="flex items-center gap-2 text-[15px] text-[#5e4730]">
          <span className="inline-flex items-center gap-1.5 font-px text-[7.5px] px-2 py-0.5 border border-[#15803d] bg-[#dcfce7] text-[#15803d]">
            <span className="w-1.5 h-1.5 bg-[#16a34a] inline-block" />
            {readyCount} READY
          </span>
          {activePairings.length > 0 && (
            <span className="inline-flex items-center gap-1.5 font-px text-[7.5px] px-2 py-0.5 border border-[#991b1b] bg-[#fee2e2] text-[#991b1b]">
              <Swords className="w-3 h-3" />
              {activePairings.length} {activePairings.length === 1 ? 'MATCH' : 'MATCHES'}
            </span>
          )}
        </div>
      </div>

      {/* Animated Match-Starting & Live Battle Pairings (visible to both participants and all spectators in the room) */}
      {activePairings.length > 0 && (
        <div className="space-y-2.5">
          {activePairings.map((pairing) => {
            const isStarting = pairing.phase === 'starting';
            const involvesMe = pairing.p0Id === myMemberId || pairing.p1Id === myMemberId;
            return (
              <div
                key={pairing.pairingId}
                className={`relative overflow-hidden border-[3px] p-2.5 sm:p-3 animate-pair-banner-enter ${
                  isStarting
                    ? 'border-[#c6984b] bg-[#fff7dc] pixel-shadow-sm'
                    : 'border-[#4f3a26] bg-[#fbf4e4]'
                }`}
              >
                {/* Status Strip */}
                <div className="flex items-center justify-between gap-2 mb-2">
                  <span
                    className={`font-px text-[7.5px] sm:text-[8px] px-2 py-0.5 border-2 border-[#1f150d] inline-flex items-center gap-1.5 ${
                      isStarting
                        ? 'bg-[#f4d18b] text-[#1f150d]'
                        : 'bg-[#b91c1c] text-white'
                    }`}
                  >
                    <Swords className="w-3 h-3" />
                    {isStarting
                      ? involvesMe
                        ? 'YOUR MATCH IS STARTING!'
                        : 'MATCH STARTING!'
                      : 'IN BATTLE'}
                  </span>
                  {isStarting && (
                    <span className="font-px text-[7.5px] text-[#b45309] animate-pair-energy-pulse">
                      ENTERING ARENA…
                    </span>
                  )}
                </div>

                {/* Animated Left vs Right Duelist Lock-In */}
                <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-2">
                  {/* Challenger (Crimson) */}
                  <div
                    className={`border-2 border-[#b91c1c] bg-[#f8ece4] px-2.5 py-2 flex items-center gap-2 min-w-0 ${
                      isStarting ? 'animate-pair-slide-left' : ''
                    }`}
                  >
                    <WizardSprite playerIndex={0} className="w-8 h-10 sm:w-9 sm:h-10 shrink-0" />
                    <div className="min-w-0">
                      <div className="font-px text-[7px] text-[#b91c1c]">
                        {pairing.p0Id === myMemberId ? 'YOU · P1' : 'CRIMSON'}
                      </div>
                      <div className="font-px text-[8.5px] sm:text-[9.5px] text-[#1f150d] truncate">
                        {pairing.p0Name}
                      </div>
                    </div>
                  </div>

                  {/* Center Animated VS Emblem */}
                  <div
                    className={`flex flex-col items-center justify-center px-1.5 ${
                      isStarting ? 'animate-pair-vs-slam' : ''
                    }`}
                  >
                    <div
                      className={`w-9 h-9 sm:w-10 sm:h-10 border-[3px] border-[#4f3a26] flex items-center justify-center font-px text-[9px] sm:text-[10px] ${
                        isStarting
                          ? 'bg-[#201710] text-[#f4d18b] pixel-shadow-sm'
                          : 'bg-[#fbf4e4] text-[#1f150d]'
                      }`}
                    >
                      VS
                    </div>
                  </div>

                  {/* Defender / Accepter (Cobalt) */}
                  <div
                    className={`border-2 border-[#1d4ed8] bg-[#ebeef4] px-2.5 py-2 flex items-center justify-end gap-2 min-w-0 text-right ${
                      isStarting ? 'animate-pair-slide-right' : ''
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="font-px text-[7px] text-[#1d4ed8]">
                        {pairing.p1Id === myMemberId ? 'YOU · P2' : 'COBALT'}
                      </div>
                      <div className="font-px text-[8.5px] sm:text-[9.5px] text-[#1f150d] truncate">
                        {pairing.p1Name}
                      </div>
                    </div>
                    <WizardSprite playerIndex={1} className="w-8 h-10 sm:w-9 sm:h-10 shrink-0" />
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Lobby Roster Rows */}
      <div className="space-y-2">
        {lobbyMembers.map((member) => {
          const isMe = member.memberId === myMemberId;
          const isLastPaired = member.memberId === lastPairedMemberId && !isMe;
          const st = getMemberStatusPresentation(member);
          const outgoingToThis = outgoingChallenge?.targetId === member.memberId;
          const incomingFromThis = incomingChallenges.find(
            (ch) => ch.challengerId === member.memberId,
          );
          const canChallenge =
            !isMe && !amIBusy && member.status === 'ready' && !outgoingToThis && !incomingFromThis;

          return (
            <div
              key={member.memberId}
              className={`border-[3px] px-3 py-2 flex flex-wrap items-center justify-between gap-2 transition-colors ${
                isMe
                  ? 'border-[#b91c1c] bg-[#f8ece4]'
                  : incomingFromThis
                    ? 'border-[#c6984b] bg-[#fff7dc]'
                    : outgoingToThis
                      ? 'border-[#1d4ed8] bg-[#ebeef4]'
                      : 'border-[#4f3a26] bg-[#fbf4e4]'
              }`}
            >
              {/* Member Identity + Status */}
              <div className="flex items-center gap-2.5 min-w-0 flex-1">
                <div className="w-9 h-9 shrink-0 border-2 border-[#4f3a26] bg-[#efe0c2] flex items-center justify-center">
                  <WizardSprite
                    playerIndex={isMe ? 0 : 1}
                    className="w-7 h-8"
                  />
                </div>
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="font-px text-[9px] sm:text-[10px] text-[#1f150d] truncate">
                      {member.nickname}
                    </span>
                    {isMe && (
                      <span className="font-px text-[6.5px] px-1.5 py-0.5 bg-[#b91c1c] text-white">
                        YOU
                      </span>
                    )}
                    {member.isHost && (
                      <span className="font-px text-[6.5px] px-1.5 py-0.5 bg-[#201710] text-[#f4d18b] border border-[#c6984b] inline-flex items-center gap-1">
                        <Crown className="w-2.5 h-2.5" />
                        HOST
                      </span>
                    )}
                    {isLastPaired && (
                      <span className="font-px text-[6.5px] px-1.5 py-0.5 border border-[#1d4ed8] bg-[#eff6ff] text-[#1d4ed8]">
                        RIVAL
                      </span>
                    )}
                  </div>

                  {/* Live Status Line */}
                  <div className="flex items-center gap-1.5 mt-1">
                    <span
                      className={`font-px text-[7px] px-1.5 py-0.5 border inline-flex items-center gap-1 ${st.badgeCls}`}
                    >
                      {member.status === 'disconnected' ? (
                        <WifiOff className="w-2.5 h-2.5" />
                      ) : (
                        <span className={`w-1.5 h-1.5 inline-block ${st.dotCls}`} />
                      )}
                      {st.label}
                    </span>
                    {outgoingToThis && (
                      <span className="text-[15px] text-[#1d4ed8] font-bold">
                        Challenge sent…
                      </span>
                    )}
                    {incomingFromThis && (
                      <span className="text-[15px] text-[#b45309] font-bold">
                        Challenging you!
                      </span>
                    )}
                  </div>
                </div>
              </div>

              {/* Row Actions */}
              <div className="flex items-center gap-1.5 shrink-0">
                {incomingFromThis ? (
                  <button
                    type="button"
                    onClick={() => onAcceptChallenge(incomingFromThis.challengeId)}
                    className="pixel-btn bg-[#15803d] hover:bg-[#166534] text-white text-[8px] px-3 py-1.5 inline-flex items-center gap-1 cursor-pointer"
                  >
                    <Check className="w-3.5 h-3.5" />
                    <span>ACCEPT</span>
                  </button>
                ) : outgoingToThis && outgoingChallenge ? (
                  <button
                    type="button"
                    onClick={() => onCancelChallenge(outgoingChallenge.challengeId)}
                    className="font-px text-[7.5px] px-2.5 py-1.5 border-2 border-[#1d4ed8] bg-[#fbf4e4] hover:bg-[#fee2e2] hover:border-[#b91c1c] hover:text-[#991b1b] text-[#1d4ed8] inline-flex items-center gap-1 cursor-pointer"
                  >
                    <X className="w-3 h-3" />
                    <span>CANCEL</span>
                  </button>
                ) : canChallenge ? (
                  <button
                    type="button"
                    onClick={() => onChallengeMember(member.memberId)}
                    className="pixel-btn bg-[#b91c1c] hover:bg-[#991b1b] text-white text-[8px] px-3 py-1.5 inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Swords className="w-3.5 h-3.5" />
                    <span>CHALLENGE</span>
                  </button>
                ) : !isMe && member.status === 'lobby' ? (
                  <span className="font-px text-[7px] text-[#5e4730] px-2 py-1 border border-dashed border-[#9e876c]">
                    NOT READY
                  </span>
                ) : null}

                {isHost && !isMe && (
                  <button
                    type="button"
                    onClick={() => onKickMember(member.memberId)}
                    title={`Kick ${member.nickname}`}
                    aria-label={`Kick ${member.nickname}`}
                    className="p-1.5 border-2 border-[#b91c1c] bg-[#fbf4e4] hover:bg-[#fee2e2] text-[#b91c1c] cursor-pointer"
                  >
                    <UserX className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            </div>
          );
        })}

        {members.length < maxPlayers && (
          <div className="border-2 border-dashed border-[#9e876c] bg-[#fbf4e4] px-3 py-2 text-center text-[16px] text-[#5e4730]">
            {maxPlayers - members.length}{' '}
            {maxPlayers - members.length === 1 ? 'open slot' : 'open slots'} in this room — share
            the room code or invite link so more players can join!
          </div>
        )}
      </div>
    </section>
  );
};
