'use client';

import React, { useRef, useState } from 'react';
import { CargoUnit, GridMode, STANDARD_PALLET_GRID, TruckDimensions } from '@/types/cargo';

interface Props {
  truck: TruckDimensions;
  units: CargoUnit[];
  gridMode: GridMode;
  selectedUid: string | null;
  onSelectUnit: (uid: string | null) => void;
  onDropFromList: (uid: string, x: number, y: number, z: number) => void;
  onDragExisting: (uid: string, x: number, y: number, z: number) => void;
}

export default function CargoViewer2D({
  truck,
  units,
  gridMode,
  selectedUid,
  onSelectUnit,
  onDropFromList,
  onDragExisting,
}: Props) {
  const topSvgRef = useRef<SVGSVGElement | null>(null);
  const sideSvgRef = useRef<SVGSVGElement | null>(null);
  const [draggingUid, setDraggingUid] = useState<string | null>(null);
  const [isDragOver, setIsDragOver] = useState(false);

  const cabWidth = 180;
  const doorWidth = 65;
  const padXLeft = 20 + cabWidth;
  const padXRight = 20 + doorWidth;
  const padYTop = 28;
  const wheelAreaHeight = 42;

  const placedUnits = units.filter((u) => u.placed);
  const rearAxlesCm = [truck.length - 120, truck.length - 255, truck.length - 390].filter(
    (pos) => pos > 150
  );

  const getTopCoords = (clientX: number, clientY: number) => {
    const svg = topSvgRef.current;
    if (!svg) return null;
    const rect = svg.getBoundingClientRect();
    const vbWidth = truck.length + padXLeft + padXRight;
    const vbHeight = truck.width + padYTop + 24;
    const x = ((clientX - rect.left) / rect.width) * vbWidth - padXLeft;
    const z = ((clientY - rect.top) / rect.height) * vbHeight - padYTop;
    return { x, z };
  };

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
    if (!isDragOver) setIsDragOver(true);
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragOver(false);
    const uid = e.dataTransfer.getData('text/unit-uid');
    const unit = units.find((u) => u.uid === uid);
    if (!unit) return;

    const coords = getTopCoords(e.clientX, e.clientY);
    const rawX = coords ? coords.x - unit.length / 2 : 0;
    const rawZ = coords ? coords.z - unit.width / 2 : 0;

    onDropFromList(uid, rawX, unit.placed ? unit.y : 0, rawZ);
    onSelectUnit(uid);
  };

  const handleTopPointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    if (!draggingUid || e.button === 2 || (e.buttons & 2) === 2) return;
    const unit = placedUnits.find((u) => u.uid === draggingUid);
    if (!unit) return;

    const coords = getTopCoords(e.clientX, e.clientY);
    if (!coords) return;

    onDragExisting(unit.uid, coords.x - unit.length / 2, unit.y, coords.z - unit.width / 2);
  };

  const handleSidePointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    if (!draggingUid || e.button === 2 || (e.buttons & 2) === 2) return;
    const unit = placedUnits.find((u) => u.uid === draggingUid);
    const svg = sideSvgRef.current;
    if (!unit || !svg) return;

    const rect = svg.getBoundingClientRect();
    const vbWidth = truck.length + padXLeft + padXRight;
    const vbHeight = truck.height + padYTop + wheelAreaHeight;
    const rawX = ((e.clientX - rect.left) / rect.width) * vbWidth - padXLeft;
    const rawYFromTop = ((e.clientY - rect.top) / rect.height) * vbHeight - padYTop;
    const rawY = truck.height - rawYFromTop - unit.height / 2;

    onDragExisting(unit.uid, rawX - unit.length / 2, rawY, unit.z);
  };

  const topVbWidth = truck.length + padXLeft + padXRight;
  const topVbHeight = truck.width + padYTop + 24;

  const sideVbWidth = truck.length + padXLeft + padXRight;
  const sideVbHeight = truck.height + padYTop + wheelAreaHeight;

  return (
    <div
      onContextMenu={(e) => e.preventDefault()}
      onDragOver={handleDragOver}
      onDragLeave={() => setIsDragOver(false)}
      onDrop={handleDrop}
      className={`flex flex-col gap-5 rounded-lg border bg-white p-4 transition ${
        isDragOver ? 'border-blue-500 ring-2 ring-blue-200' : 'border-slate-200'
      }`}
    >
      <div>
        <div className="mb-2 flex items-center justify-between text-xs font-medium uppercase tracking-wider text-slate-500">
          <span>Vista Planta (Cabina ← Frente Carga · Boca Portón →)</span>
          <span>{truck.length} × {truck.width} cm</span>
        </div>
        <svg
          ref={topSvgRef}
          viewBox={`0 0 ${topVbWidth} ${topVbHeight}`}
          onContextMenu={(e) => e.preventDefault()}
          onDragOver={handleDragOver}
          onDrop={handleDrop}
          onPointerMove={handleTopPointerMove}
          onPointerUp={() => setDraggingUid(null)}
          className="max-h-[255px] w-full rounded border border-slate-200 bg-slate-50 select-none"
        >
          <rect
            x={20}
            y={padYTop + truck.width * 0.1}
            width={cabWidth - 10}
            height={truck.width * 0.8}
            rx={12}
            fill="#1e3a8a"
            stroke="#0f172a"
            strokeWidth={3}
          />
          <text
            x={20 + (cabWidth - 10) / 2}
            y={padYTop + truck.width / 2}
            textAnchor="middle"
            dominantBaseline="middle"
            fontSize={26}
            fill="#ffffff"
            fontWeight={700}
          >
            CABINA
          </text>

          <rect
            x={padXLeft + truck.length}
            y={padYTop}
            width={doorWidth - 10}
            height={truck.width}
            fill="#e2e8f0"
            stroke="#475569"
            strokeWidth={2.5}
          />
          <text
            x={padXLeft + truck.length + (doorWidth - 10) / 2}
            y={padYTop + truck.width / 2}
            textAnchor="middle"
            dominantBaseline="middle"
            fontSize={16}
            fill="#334155"
            fontWeight={700}
            transform={`rotate(90 ${padXLeft + truck.length + (doorWidth - 10) / 2} ${padYTop + truck.width / 2})`}
          >
            PORTÓN
          </text>

          <rect
            x={padXLeft}
            y={padYTop}
            width={truck.length}
            height={truck.width}
            fill="#f8fafc"
            stroke="#334155"
            strokeWidth={4}
          />

          {gridMode === 'grid' &&
            Array.from({ length: Math.floor(truck.length / STANDARD_PALLET_GRID.stepLength) }).map((_, i) => {
              const gx = padXLeft + (i + 1) * STANDARD_PALLET_GRID.stepLength;
              if (gx >= padXLeft + truck.length) return null;
              return (
                <line
                  key={`vx-${i}`}
                  x1={gx}
                  y1={padYTop}
                  x2={gx}
                  y2={padYTop + truck.width}
                  stroke="#cbd5e1"
                  strokeDasharray="8 6"
                  strokeWidth={2}
                />
              );
            })}

          {gridMode === 'grid' &&
            Array.from({ length: Math.floor(truck.width / STANDARD_PALLET_GRID.stepWidth) }).map((_, i) => {
              const gz = padYTop + (i + 1) * STANDARD_PALLET_GRID.stepWidth;
              if (gz >= padYTop + truck.width) return null;
              return (
                <line
                  key={`hz-${i}`}
                  x1={padXLeft}
                  y1={gz}
                  x2={padXLeft + truck.length}
                  y2={gz}
                  stroke="#94a3b8"
                  strokeDasharray="6 6"
                  strokeWidth={2.5}
                />
              );
            })}

          {rearAxlesCm.map((axCm, idx) => (
            <line
              key={`pl-axle-${idx}`}
              x1={padXLeft + axCm}
              y1={padYTop - 10}
              x2={padXLeft + axCm}
              y2={padYTop + truck.width + 10}
              stroke="#ef4444"
              strokeDasharray="4 4"
              strokeWidth={2}
              opacity={0.55}
            />
          ))}

          {placedUnits.map((unit) => {
            const isSelected = unit.uid === selectedUid || unit.uid === draggingUid;
            return (
              <g
                key={`top-${unit.uid}`}
                className="cursor-grab active:cursor-grabbing"
                onContextMenu={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                }}
                onPointerDown={(e) => {
                  if (e.button === 2) {
                    e.stopPropagation();
                    return;
                  }
                  e.stopPropagation();
                  onSelectUnit(unit.uid);
                  setDraggingUid(unit.uid);
                }}
              >
                <rect
                  x={padXLeft + unit.x}
                  y={padYTop + unit.z}
                  width={unit.length}
                  height={unit.width}
                  fill={unit.color}
                  fillOpacity={0.88}
                  stroke={isSelected ? '#facc15' : '#0f172a'}
                  strokeWidth={isSelected ? 5 : 2.5}
                />
                <text
                  x={padXLeft + unit.x + unit.length / 2}
                  y={padYTop + unit.z + unit.width / 2}
                  textAnchor="middle"
                  dominantBaseline="middle"
                  fontSize={Math.max(15, Math.min(unit.length, unit.width) * 0.19)}
                  fill="#ffffff"
                  fontWeight={700}
                >
                  {unit.code}
                </text>
              </g>
            );
          })}
        </svg>
      </div>

      <div>
        <div className="mb-2 flex items-center justify-between text-xs font-medium uppercase tracking-wider text-slate-500">
          <span>Vista Lateral (Cabina · Ejes / Ruedas · Portón)</span>
          <span>{truck.length} × {truck.height} cm</span>
        </div>
        <svg
          ref={sideSvgRef}
          viewBox={`0 0 ${sideVbWidth} ${sideVbHeight}`}
          onContextMenu={(e) => e.preventDefault()}
          onDragOver={handleDragOver}
          onDrop={handleDrop}
          onPointerMove={handleSidePointerMove}
          onPointerUp={() => setDraggingUid(null)}
          className="max-h-[245px] w-full rounded border border-slate-200 bg-slate-50 select-none"
        >
          <rect
            x={20}
            y={padYTop + truck.height - 235}
            width={cabWidth - 10}
            height={235}
            rx={14}
            fill="#1e3a8a"
            stroke="#0f172a"
            strokeWidth={3}
          />
          <text
            x={20 + (cabWidth - 10) / 2}
            y={padYTop + truck.height - 115}
            textAnchor="middle"
            dominantBaseline="middle"
            fontSize={22}
            fill="#ffffff"
            fontWeight={700}
          >
            CABINA
          </text>

          <circle
            cx={58}
            cy={padYTop + truck.height + 18}
            r={22}
            fill="#1e293b"
            stroke="#94a3b8"
            strokeWidth={5}
          />
          <circle
            cx={142}
            cy={padYTop + truck.height + 18}
            r={22}
            fill="#1e293b"
            stroke="#94a3b8"
            strokeWidth={5}
          />

          {rearAxlesCm.map((axCm, idx) => (
            <circle
              key={`side-wheel-${idx}`}
              cx={padXLeft + axCm}
              cy={padYTop + truck.height + 18}
              r={22}
              fill="#1e293b"
              stroke="#94a3b8"
              strokeWidth={5}
            />
          ))}

          <rect
            x={padXLeft + truck.length}
            y={padYTop}
            width={doorWidth - 10}
            height={truck.height}
            fill="#e2e8f0"
            stroke="#475569"
            strokeWidth={2.5}
          />
          <text
            x={padXLeft + truck.length + (doorWidth - 10) / 2}
            y={padYTop + truck.height / 2}
            textAnchor="middle"
            dominantBaseline="middle"
            fontSize={16}
            fill="#334155"
            fontWeight={700}
            transform={`rotate(90 ${padXLeft + truck.length + (doorWidth - 10) / 2} ${padYTop + truck.height / 2})`}
          >
            PORTÓN
          </text>

          <rect
            x={padXLeft}
            y={padYTop}
            width={truck.length}
            height={truck.height}
            fill="#f8fafc"
            stroke="#334155"
            strokeWidth={4}
          />

          {gridMode === 'grid' &&
            Array.from({ length: Math.floor(truck.height / STANDARD_PALLET_GRID.stepHeight) }).map((_, i) => {
              const gy = padYTop + truck.height - (i + 1) * STANDARD_PALLET_GRID.stepHeight;
              if (gy <= padYTop) return null;
              return (
                <line
                  key={`lvl-${i}`}
                  x1={padXLeft}
                  y1={gy}
                  x2={padXLeft + truck.length}
                  y2={gy}
                  stroke="#cbd5e1"
                  strokeDasharray="8 6"
                  strokeWidth={2}
                />
              );
            })}

          {placedUnits.map((unit) => {
            const isSelected = unit.uid === selectedUid || unit.uid === draggingUid;
            return (
              <g
                key={`side-${unit.uid}`}
                className="cursor-grab active:cursor-grabbing"
                onContextMenu={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                }}
                onPointerDown={(e) => {
                  if (e.button === 2) {
                    e.stopPropagation();
                    return;
                  }
                  e.stopPropagation();
                  onSelectUnit(unit.uid);
                  setDraggingUid(unit.uid);
                }}
              >
                <rect
                  x={padXLeft + unit.x}
                  y={padYTop + (truck.height - unit.y - unit.height)}
                  width={unit.length}
                  height={unit.height}
                  fill={unit.color}
                  fillOpacity={0.88}
                  stroke={isSelected ? '#facc15' : '#0f172a'}
                  strokeWidth={isSelected ? 5 : 2.5}
                />
              </g>
            );
          })}
        </svg>
      </div>
    </div>
  );
}