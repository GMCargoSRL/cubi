import { CargoUnit, GridMode, STANDARD_PALLET_GRID, TruckDimensions } from '@/types/cargo';

export function boxesOverlap(
  ax: number, ay: number, az: number, al: number, ah: number, aw: number,
  bx: number, by: number, bz: number, bl: number, bh: number, bw: number
): boolean {
  return (
    ax < bx + bl - 0.01 &&
    ax + al > bx + 0.01 &&
    ay < by + bh - 0.01 &&
    ay + ah > by + 0.01 &&
    az < bz + bw - 0.01 &&
    az + aw > bz + 0.01
  );
}

export function snapCoord(value: number, step: number, gridMode: GridMode): number {
  if (gridMode === 'grid') {
    return Math.round(value / step) * step;
  }
  return Math.round(value);
}

/**
 * Calcula una posición válida dentro del camión sin superponerse con otros bultos.
 * Si `snapToNeighbors` está activo, intenta pegar el bulto al borde más cercano de otros bultos.
 */
export function resolveValidPosition(
  unit: CargoUnit,
  rawX: number,
  rawY: number,
  rawZ: number,
  others: CargoUnit[],
  truck: TruckDimensions,
  gridMode: GridMode,
  snapToNeighbors: boolean
): { x: number; y: number; z: number } | null {
  const stepX = gridMode === 'grid' ? STANDARD_PALLET_GRID.stepLength : 1;
  const stepY = gridMode === 'grid' ? STANDARD_PALLET_GRID.stepHeight : 1;
  const stepZ = gridMode === 'grid' ? STANDARD_PALLET_GRID.stepWidth : 1;

  let x = snapCoord(rawX, stepX, gridMode);
  let y = snapCoord(rawY, stepY, gridMode);
  let z = snapCoord(rawZ, stepZ, gridMode);

  x = Math.max(0, Math.min(truck.length - unit.length, x));
  y = Math.max(0, Math.min(truck.height - unit.height, y));
  z = Math.max(0, Math.min(truck.width - unit.width, z));

  // Si está activado "Pegar a bultos", buscar bordes cercanos para pegar al ras
  if (snapToNeighbors) {
    const snapThreshold = 22; // cm de proximidad para pegar

    for (const o of others) {
      // Pegar en X (delante o detrás del otro bulto) si coinciden en Y y Z
      const sameYZ =
        y < o.y + o.height && y + unit.height > o.y &&
        z < o.z + o.width && z + unit.width > o.z;
      if (sameYZ) {
        if (Math.abs(x - (o.x + o.length)) <= snapThreshold) {
          x = o.x + o.length;
        } else if (Math.abs((x + unit.length) - o.x) <= snapThreshold) {
          x = o.x - unit.length;
        }
      }

      // Pegar en Z (al lado del otro bulto) si coinciden en X y Y
      const sameXY =
        x < o.x + o.length && x + unit.length > o.x &&
        y < o.y + o.height && y + unit.height > o.y;
      if (sameXY) {
        if (Math.abs(z - (o.z + o.width)) <= snapThreshold) {
          z = o.z + o.width;
        } else if (Math.abs((z + unit.width) - o.z) <= snapThreshold) {
          z = o.z - unit.width;
        }
      }

      // Apoyar encima en Y si el otro bulto es apilable y coinciden en X y Z
      const sameXZ =
        x < o.x + o.length && x + unit.length > o.x &&
        z < o.z + o.width && z + unit.width > o.z;
      if (sameXZ && o.stackable && Math.abs(y - (o.y + o.height)) <= snapThreshold) {
        y = o.y + o.height;
      }
    }

    x = Math.max(0, Math.min(truck.length - unit.length, x));
    y = Math.max(0, Math.min(truck.height - unit.height, y));
    z = Math.max(0, Math.min(truck.width - unit.width, z));
  }

  // Verificar que no se superponga con ningún bulto colocado
  const collides = others.some((o) =>
    boxesOverlap(x, y, z, unit.length, unit.height, unit.width, o.x, o.y, o.z, o.length, o.height, o.width)
  );

  if (!collides) {
    return { x, y, z };
  }

  // Si colisiona, intentar deslizar en X o Z manteniendo la misma altura Y
  const candidates = [
    { x: Math.max(0, Math.min(truck.length - unit.length, x)), y, z: Math.max(0, Math.min(truck.width - unit.width, z)) },
    { x: Math.max(0, Math.min(truck.length - unit.length, snapCoord(rawX, stepX, gridMode))), y, z },
    { x, y, z: Math.max(0, Math.min(truck.width - unit.width, snapCoord(rawZ, stepZ, gridMode))) },
  ];

  for (const c of candidates) {
    const hit = others.some((o) =>
      boxesOverlap(c.x, c.y, c.z, unit.length, unit.height, unit.width, o.x, o.y, o.z, o.length, o.height, o.width)
    );
    if (!hit) return c;
  }

  // No se permite superposición
  return null;
}

export function findFirstFreeSpot(
  unit: CargoUnit,
  others: CargoUnit[],
  truck: TruckDimensions,
  gridMode: GridMode
): { x: number; y: number; z: number } {
  const stepX = gridMode === 'grid' ? STANDARD_PALLET_GRID.stepLength : 20;
  const stepZ = gridMode === 'grid' ? STANDARD_PALLET_GRID.stepWidth : 20;
  const stepY = gridMode === 'grid' ? STANDARD_PALLET_GRID.stepHeight : 20;

  for (let y = 0; y + unit.height <= truck.height; y += stepY) {
    for (let x = 0; x + unit.length <= truck.length; x += stepX) {
      for (let z = 0; z + unit.width <= truck.width; z += stepZ) {
        const hit = others.some((o) =>
          boxesOverlap(x, y, z, unit.length, unit.height, unit.width, o.x, o.y, o.z, o.length, o.height, o.width)
        );
        if (!hit) return { x, y, z };
      }
    }
  }

  return { x: 0, y: 0, z: 0 };
}