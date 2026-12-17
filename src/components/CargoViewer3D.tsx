'use client';

import React, { useMemo, useState } from 'react';
import { Canvas, ThreeEvent } from '@react-three/fiber';
import { OrbitControls, Edges, Text } from '@react-three/drei';
import {
  CargoUnit,
  GridMode,
  STANDARD_PALLET_GRID,
  TruckDimensions,
  VehicleModel,
} from '@/types/cargo';

interface Props {
  truck: TruckDimensions;
  vehicleModel: VehicleModel;
  units: CargoUnit[];
  gridMode: GridMode;
  selectedUid: string | null;
  onSelectUnit: (uid: string | null) => void;
  onDropFromList: (uid: string, x: number, y: number, z: number) => void;
  onDragExisting: (uid: string, x: number, y: number, z: number) => void;
}

const SCALE = 0.01;

function WheelPair({
  xPos,
  yPos,
  tW,
  radius = 0.5,
  thickness = 0.24,
}: {
  xPos: number;
  yPos: number;
  tW: number;
  radius?: number;
  thickness?: number;
}) {
  const zLeft = -0.06;
  const zRight = tW + 0.06;

  return (
    <group>
      <mesh position={[xPos, yPos, zLeft]} rotation={[Math.PI / 2, 0, 0]}>
        <cylinderGeometry args={[radius, radius, thickness, 20]} />
        <meshStandardMaterial color="#1e293b" roughness={0.85} />
      </mesh>
      <mesh position={[xPos, yPos, zLeft]} rotation={[Math.PI / 2, 0, 0]}>
        <cylinderGeometry args={[radius * 0.52, radius * 0.52, thickness + 0.02, 16]} />
        <meshStandardMaterial color="#94a3b8" metalness={0.5} roughness={0.4} />
      </mesh>

      <mesh position={[xPos, yPos, zRight]} rotation={[Math.PI / 2, 0, 0]}>
        <cylinderGeometry args={[radius, radius, thickness, 20]} />
        <meshStandardMaterial color="#1e293b" roughness={0.85} />
      </mesh>
      <mesh position={[xPos, yPos, zRight]} rotation={[Math.PI / 2, 0, 0]}>
        <cylinderGeometry args={[radius * 0.52, radius * 0.52, thickness + 0.02, 16]} />
        <meshStandardMaterial color="#94a3b8" metalness={0.5} roughness={0.4} />
      </mesh>

      <mesh position={[xPos, yPos, tW / 2]} rotation={[0, 0, Math.PI / 2]}>
        <cylinderGeometry args={[0.07, 0.07, tW + 0.16, 12]} />
        <meshStandardMaterial color="#475569" metalness={0.6} roughness={0.4} />
      </mesh>
    </group>
  );
}

function CarretaStructure({ tL, tH, tW }: { tL: number; tH: number; tW: number }) {
  const railHeight = Math.min(0.75, tH * 0.32);
  const archCount = Math.max(3, Math.floor(tL / 2.2));
  const arches = Array.from({ length: archCount }, (_, i) => ((i + 0.5) / archCount) * tL);

  return (
    <group>
      <mesh position={[tL / 2, railHeight / 2, 0.02]}>
        <boxGeometry args={[tL, railHeight, 0.04]} />
        <meshStandardMaterial color="#eab308" roughness={0.5} />
        <Edges color="#854d0e" />
      </mesh>
      <mesh position={[tL / 2, railHeight / 2, tW - 0.02]}>
        <boxGeometry args={[tL, railHeight, 0.04]} />
        <meshStandardMaterial color="#eab308" roughness={0.5} />
        <Edges color="#854d0e" />
      </mesh>
      <mesh position={[0.02, railHeight / 2, tW / 2]}>
        <boxGeometry args={[0.04, railHeight, tW]} />
        <meshStandardMaterial color="#eab308" roughness={0.5} />
        <Edges color="#854d0e" />
      </mesh>

      {arches.map((ax, idx) => (
        <group key={`arch-${idx}`}>
          <mesh position={[ax, tH / 2, 0.02]}>
            <boxGeometry args={[0.03, tH, 0.03]} />
            <meshStandardMaterial color="#475569" metalness={0.4} roughness={0.6} />
          </mesh>
          <mesh position={[ax, tH / 2, tW - 0.02]}>
            <boxGeometry args={[0.03, tH, 0.03]} />
            <meshStandardMaterial color="#475569" metalness={0.4} roughness={0.6} />
          </mesh>
          <mesh position={[ax, tH - 0.02, tW / 2]}>
            <boxGeometry args={[0.03, 0.03, tW]} />
            <meshStandardMaterial color="#475569" metalness={0.4} roughness={0.6} />
          </mesh>
        </group>
      ))}

      <mesh position={[tL / 2, tH, tW / 2]}>
        <boxGeometry args={[tL, 0.02, tW]} />
        <meshBasicMaterial color="#fde047" transparent opacity={0.14} depthWrite={false} />
        <Edges color="#ca8a04" />
      </mesh>
    </group>
  );
}

function isRightMouse(e: ThreeEvent<PointerEvent>): boolean {
  return e.button === 2 || e.nativeEvent?.button === 2 || ((e.buttons ?? 0) & 2) === 2;
}

export default function CargoViewer3D({
  truck,
  vehicleModel,
  units,
  gridMode,
  selectedUid,
  onSelectUnit,
  onDropFromList,
  onDragExisting,
}: Props) {
  const [draggingUid, setDraggingUid] = useState<string | null>(null);
  const [isDragOver, setIsDragOver] = useState(false);

  const tL = truck.length * SCALE;
  const tH = truck.height * SCALE;
  const tW = truck.width * SCALE;

  const isFord915 = vehicleModel === 'ford915';
  const wheelRadius = isFord915 ? 0.44 : 0.52;
  const chassisHeight = 0.14;
  const floorY = wheelRadius * 2 + chassisHeight;

  const cabLength = isFord915 ? 1.45 : 2.15;
  const cabHeight = isFord915 ? 1.95 : 2.4;
  const cabCenterX = isFord915 ? -0.35 - cabLength / 2 : -0.65 - cabLength / 2;
  const cabColor = isFord915 ? '#f8fafc' : '#1d4ed8';

  const cabAxles = useMemo(() => {
    if (isFord915) return [cabCenterX];
    const frontAxle = cabCenterX - 0.52;
    const rearTractorAxle = Math.max(cabCenterX + 0.72, 0.42);
    return [frontAxle, rearTractorAxle];
  }, [isFord915, cabCenterX]);

  const semiAxles = useMemo(() => {
    if (isFord915) return [Math.max(1.0, tL - 1.25)];
    const midRear = Math.min(tL - 3.6, tL * 0.64);
    const tandemRearA = Math.max(midRear + 1.4, tL - 2.35);
    const tandemRearB = Math.max(tandemRearA + 1.15, tL - 1.15);
    return [midRear, tandemRearA, tandemRearB];
  }, [isFord915, tL]);

  const placedUnits = units.filter((u) => u.placed);
  const draggingUnit = placedUnits.find((u) => u.uid === draggingUid) || null;

  const handleFloorPointerMove = (e: ThreeEvent<PointerEvent>) => {
    if (!draggingUnit || isRightMouse(e)) return;
    e.stopPropagation();

    const localXCm = (e.point.x + tL / 2) / SCALE - draggingUnit.length / 2;
    const localZCm = (e.point.z + tW / 2) / SCALE - draggingUnit.width / 2;
    onDragExisting(draggingUnit.uid, localXCm, draggingUnit.y, localZCm);
  };

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragOver(false);
    const uid = e.dataTransfer.getData('text/unit-uid');
    const unit = units.find((u) => u.uid === uid);
    if (!unit) return;
    onDropFromList(uid, 0, unit.placed ? unit.y : 0, 0);
    onSelectUnit(uid);
  };

  const gridLines: React.ReactNode[] = [];
  if (gridMode === 'grid') {
    for (let x = STANDARD_PALLET_GRID.stepLength; x < truck.length; x += STANDARD_PALLET_GRID.stepLength) {
      gridLines.push(
        <mesh key={`gx-${x}`} position={[x * SCALE, 0.035, tW / 2]}>
          <boxGeometry args={[0.02, 0.008, tW]} />
          <meshBasicMaterial color="#475569" transparent opacity={0.75} />
        </mesh>
      );
    }
    for (let z = STANDARD_PALLET_GRID.stepWidth; z < truck.width; z += STANDARD_PALLET_GRID.stepWidth) {
      gridLines.push(
        <mesh key={`gz-${z}`} position={[tL / 2, 0.035, z * SCALE]}>
          <boxGeometry args={[tL, 0.008, 0.02]} />
          <meshBasicMaterial color="#2563eb" transparent opacity={0.75} />
        </mesh>
      );
    }
  }

  return (
    <div
      onContextMenu={(e) => e.preventDefault()}
      onDragOver={(e) => {
        e.preventDefault();
        setIsDragOver(true);
      }}
      onDragLeave={() => setIsDragOver(false)}
      onDrop={handleDrop}
      onPointerUp={(e) => {
        if (e.button === 2) {
          setDraggingUid(null);
          return;
        }
        setDraggingUid(null);
      }}
      className={`relative h-[520px] w-full overflow-hidden rounded-lg border bg-slate-50 transition ${
        isDragOver ? 'border-blue-500 ring-2 ring-blue-200' : 'border-slate-200'
      }`}
    >
      <Canvas camera={{ position: [tL * 0.75, Math.max(4.5, tH * 2.4), Math.max(6.5, tW * 3.5)], fov: 42 }}>
        <ambientLight intensity={0.85} />
        <directionalLight position={[12, 18, 12]} intensity={0.9} />

        <group position={[-tL / 2, 0, -tW / 2]}>
          <group position={[cabCenterX, 0, tW / 2]}>
            <mesh position={[0, wheelRadius + cabHeight / 2, 0]}>
              <boxGeometry args={[cabLength, cabHeight, tW * 0.92]} />
              <meshStandardMaterial color={cabColor} roughness={0.45} metalness={0.15} />
              <Edges color="#0f172a" />
            </mesh>
            <mesh position={[-cabLength / 2 + 0.02, wheelRadius + cabHeight * 0.68, 0]}>
              <boxGeometry args={[0.04, cabHeight * 0.34, tW * 0.82]} />
              <meshStandardMaterial color="#93c5fd" roughness={0.2} metalness={0.1} />
            </mesh>
            <Text
              position={[0, wheelRadius + cabHeight + 0.25, 0]}
              fontSize={0.24}
              color="#1e3a8a"
              anchorX="center"
              anchorY="middle"
            >
              {isFord915 ? 'FORD 915' : 'CABINA'}
            </Text>
          </group>

          {!isFord915 && (
            <mesh position={[cabCenterX + cabLength * 0.45, floorY - chassisHeight / 2 - 0.04, tW / 2]}>
              <boxGeometry args={[cabLength + 1.45, chassisHeight, tW * 0.78]} />
              <meshStandardMaterial color="#1e293b" metalness={0.5} roughness={0.5} />
            </mesh>
          )}

          {cabAxles.map((axX, idx) => (
            <WheelPair
              key={`cab-axle-${idx}`}
              xPos={axX}
              yPos={wheelRadius}
              tW={tW * 0.92}
              radius={wheelRadius}
            />
          ))}

          {semiAxles.map((axX, idx) => (
            <WheelPair
              key={`semi-axle-${idx}`}
              xPos={axX}
              yPos={wheelRadius}
              tW={tW}
              radius={wheelRadius}
            />
          ))}

          <mesh position={[tL / 2, floorY - chassisHeight / 2, tW / 2]}>
            <boxGeometry args={[tL + 0.3, chassisHeight, tW * 0.84]} />
            <meshStandardMaterial color="#334155" metalness={0.5} roughness={0.5} />
          </mesh>

          <Text
            position={[tL + 0.35, floorY + 0.25, tW / 2]}
            fontSize={0.24}
            color="#475569"
            anchorX="center"
            anchorY="middle"
          >
            PORTÓN
          </Text>

          <group position={[0, floorY, 0]}>
            <mesh
              position={[tL / 2, 0.015, tW / 2]}
              onPointerMove={handleFloorPointerMove}
              onPointerUp={() => setDraggingUid(null)}
            >
              <boxGeometry args={[tL, 0.03, tW]} />
              <meshStandardMaterial color="#e2e8f0" roughness={0.8} />
            </mesh>

            {gridLines}

            {vehicleModel === 'carreta' ? (
              <CarretaStructure tL={tL} tH={tH} tW={tW} />
            ) : (
              <mesh position={[tL / 2, tH / 2 + 0.03, tW / 2]}>
                <boxGeometry args={[tL, tH, tW]} />
                <meshBasicMaterial color="#94a3b8" transparent opacity={0.07} depthWrite={false} />
                <Edges color="#475569" />
              </mesh>
            )}

            {placedUnits.map((unit) => {
              const l = unit.length * SCALE;
              const h = unit.height * SCALE;
              const w = unit.width * SCALE;
              const cx = unit.x * SCALE + l / 2;
              const cy = 0.03 + unit.y * SCALE + h / 2;
              const cz = unit.z * SCALE + w / 2;
              const isSelected = unit.uid === selectedUid || unit.uid === draggingUid;

              return (
                <mesh
                  key={unit.uid}
                  position={[cx, cy, cz]}
                  onPointerDown={(e) => {
                    if (isRightMouse(e)) {
                      e.stopPropagation();
                      return;
                    }
                    e.stopPropagation();
                    onSelectUnit(unit.uid);
                    setDraggingUid(unit.uid);
                  }}
                  onPointerMove={handleFloorPointerMove}
                  onPointerUp={() => setDraggingUid(null)}
                >
                  <boxGeometry args={[l - 0.012, h - 0.012, w - 0.012]} />
                  <meshStandardMaterial
                    color={unit.color}
                    roughness={0.55}
                    emissive={isSelected ? '#ffffff' : '#000000'}
                    emissiveIntensity={isSelected ? 0.18 : 0}
                  />
                  <Edges color={isSelected ? '#facc15' : '#0f172a'} />
                </mesh>
              );
            })}
          </group>
        </group>

        <OrbitControls enabled={!draggingUid} makeDefault />
        <gridHelper args={[30, 30, '#e2e8f0', '#f1f5f9']} position={[0, 0, 0]} />
      </Canvas>
    </div>
  );
}