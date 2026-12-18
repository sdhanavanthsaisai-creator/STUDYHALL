'use client';

// ─── Interior seats & study desks (walk up, press E / tap Sit) ────────────────
// Renders a cushion/bench/chair plus a small study desk in front of it for
// every seat in seat-layout. Seats never block movement; proximity to the
// player is tracked each frame and written to the shared world UI store.

import { memo } from 'react';
import { useFrame } from '@react-three/fiber';
import { SEATS, nearestSeat, type SeatDef } from './seat-layout';
import { playerRef, useWorldUI } from './world-store';

function SeatDesk({ seat }: { seat: SeatDef }) {
  const y = seat.y;
  const cushionColor = seat.kind === 'bench' ? '#8a5a32' : seat.kind === 'chair' ? '#4b5563' : '#a63b3f';
  const trim = '#e6c78a';
  return (
    <group>
      {/* Seat */}
      <group position={[seat.x, y, seat.z]} rotation-y={seat.yaw}>
        {seat.kind === 'cushion' && (
          <>
            <mesh position={[0, 0.1, 0]}>
              <boxGeometry args={[0.82, 0.18, 0.82]} />
              <meshStandardMaterial color={cushionColor} roughness={0.85} />
            </mesh>
            <mesh position={[0, 0.2, 0]}>
              <boxGeometry args={[0.64, 0.04, 0.64]} />
              <meshStandardMaterial color={trim} emissive={trim} emissiveIntensity={0.18} roughness={0.6} />
            </mesh>
          </>
        )}
        {seat.kind === 'chair' && (
          <>
            <mesh position={[0, 0.38, 0]}>
              <boxGeometry args={[0.62, 0.12, 0.62]} />
              <meshStandardMaterial color={cushionColor} roughness={0.75} />
            </mesh>
            <mesh position={[0, 0.78, -0.27]}>
              <boxGeometry args={[0.62, 0.68, 0.1]} />
              <meshStandardMaterial color={cushionColor} roughness={0.75} />
            </mesh>
            {[[-0.24, -0.24], [0.24, -0.24], [-0.24, 0.24], [0.24, 0.24]].map(([lx, lz]) => (
              <mesh key={`${lx},${lz}`} position={[lx, 0.17, lz]}>
                <boxGeometry args={[0.09, 0.34, 0.09]} />
                <meshStandardMaterial color="#4a3520" roughness={0.8} />
              </mesh>
            ))}
            <mesh position={[0, 0.46, 0.31]}>
              <boxGeometry args={[0.62, 0.04, 0.04]} />
              <meshStandardMaterial color={trim} emissive={trim} emissiveIntensity={0.25} />
            </mesh>
          </>
        )}
        {seat.kind === 'bench' && (
          <>
            {[-0.28, 0.28].map((lx) => (
              <mesh key={lx} position={[lx, 0.36, 0]}>
                <boxGeometry args={[0.52, 0.1, 0.62]} />
                <meshStandardMaterial color={cushionColor} roughness={0.8} />
              </mesh>
            ))}
            <mesh position={[0, 0.42, 0]}>
              <boxGeometry args={[1.12, 0.035, 0.06]} />
              <meshStandardMaterial color={trim} emissive={trim} emissiveIntensity={0.2} />
            </mesh>
            {[-0.62, 0.62].map((lx) => (
              <mesh key={lx} position={[lx, 0.16, 0]}>
                <boxGeometry args={[0.1, 0.32, 0.48]} />
                <meshLambertMaterial color="#4a3520" />
              </mesh>
            ))}
          </>
        )}
      </group>
      {/* Low study desk with a softly glowing tablet/screen. */}
      <group position={[seat.deskX, y, seat.deskZ]} rotation-y={seat.yaw}>
        <mesh position={[0, 0.5, 0]}>
          <boxGeometry args={[0.95, 0.08, 0.52]} />
          <meshStandardMaterial color="#4a3520" roughness={0.75} />
        </mesh>
        {[[-0.38, -0.18], [0.38, -0.18], [-0.38, 0.18], [0.38, 0.18]].map(([lx, lz]) => (
          <mesh key={`${lx},${lz}`} position={[lx, 0.25, lz]}>
            <boxGeometry args={[0.08, 0.5, 0.08]} />
            <meshLambertMaterial color="#3a2a1a" />
          </mesh>
        ))}
        <mesh position={[0, 0.58, 0]} rotation-x={-0.55}>
          <boxGeometry args={[0.46, 0.24, 0.035]} />
          <meshBasicMaterial color="#ffe9b0" toneMapped={false} />
        </mesh>
        <mesh position={[0, 0.62, -0.12]} rotation-x={-0.55}>
          <boxGeometry args={[0.52, 0.3, 0.035]} />
          <meshLambertMaterial color="#2b2b30" />
        </mesh>
      </group>
    </group>
  );
}

function SeatInteraction() {
  useFrame(() => {
    const ui = useWorldUI.getState();
    if (ui.seatedSeatId) {
      if (ui.nearSeatId !== null) ui.setNearSeat(null);
      return;
    }
    if (ui.openBuilding || ui.buildMode || ui.mapOpen || ui.emoteOpen || ui.focusPickerOpen) {
      if (ui.nearSeatId !== null) ui.setNearSeat(null);
      return;
    }
    const seat = nearestSeat(playerRef.x, playerRef.z, 1.35);
    const id = seat ? seat.id : null;
    if (id !== ui.nearSeatId) ui.setNearSeat(id);
  });

  return (
    <group name="interactive-seats">
      {SEATS.map((seat) => <SeatDesk key={seat.id} seat={seat} />)}
    </group>
  );
}

export default memo(SeatInteraction);
