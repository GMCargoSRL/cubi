import { CargoItem, PlacedItem, PackResult, TruckDimensions } from '@/types/cargo';

export function packCargo(truck: TruckDimensions, items: CargoItem[]): PackResult {
  // Expandir cantidades a unidades individuales
  const units: (Omit<CargoItem, 'quantity'> & { uid: string })[] = [];
  items.forEach((item) => {
    for (let i = 0; i < item.quantity; i++) {
      units.push({
        uid: `${item.id}-${i + 1}`,
        id: item.id,
        label: item.label,
        type: item.type,
        length: item.length,
        width: item.width,
        height: item.height,
        weight: item.weight,
        stackable: item.stackable,
        color: item.color,
      });
    }
  });

  // Ordenar: primero los de mayor base, luego los apilables abajo si hace falta soportar carga
  units.sort((a, b) => {
    if (a.stackable !== b.stackable) return a.stackable ? -1 : 1;
    const baseA = a.length * a.width;
    const baseB = b.length * b.width;
    if (baseB !== baseA) return baseB - baseA;
    return b.weight - a.weight;
  });

  const placed: PlacedItem[] = [];
  let unplacedCount = 0;
  let totalWeight = 0;

  // Puntos candidatos (esquinas libres) donde intentar apoyar un bulto
  const candidatePoints: { x: number; y: number; z: number }[] = [{ x: 0, y: 0, z: 0 }];

  const overlaps = (
    ax: number, ay: number, az: number, al: number, ah: number, aw: number,
    b: PlacedItem
  ) => {
    return (
      ax < b.x + b.length &&
      ax + al > b.x &&
      ay < b.y + b.height &&
      ay + ah > b.y &&
      az < b.z + b.width &&
      az + aw > b.z
    );
  };

  const hasSupport = (x: number, y: number, z: number, l: number, w: number): boolean => {
    if (y === 0) return true; // Está en el piso
    // Verificar que al menos apoye en bultos apilables
    const supporting = placed.filter(
      (p) =>
        Math.abs(p.y + p.height - y) < 0.1 &&
        x < p.x + p.length &&
        x + l > p.x &&
        z < p.z + p.width &&
        z + w > p.z
    );
    if (supporting.length === 0) return false;
    return supporting.every((p) => {
      const original = items.find((i) => i.id === p.itemId);
      return original ? original.stackable : false;
    });
  };

  for (const unit of units) {
    // Ordenar puntos: primero más cerca del fondo (x), luego piso (y), luego izquierda (z)
    candidatePoints.sort((a, b) => a.x - b.x || a.z - b.z || a.y - b.y);

    let fit = false;
    for (const pt of candidatePoints) {
      // Probar orientación normal y rotada 90° en planta
      const orientations = [
        { l: unit.length, w: unit.width },
        { l: unit.width, w: unit.length },
      ];

      for (const ori of orientations) {
        if (
          pt.x + ori.l <= truck.length &&
          pt.y + unit.height <= truck.height &&
          pt.z + ori.w <= truck.width
        ) {
          const collides = placed.some((p) =>
            overlaps(pt.x, pt.y, pt.z, ori.l, unit.height, ori.w, p)
          );
          if (!collides && hasSupport(pt.x, pt.y, pt.z, ori.l, ori.w)) {
            placed.push({
              uid: unit.uid,
              itemId: unit.id,
              label: unit.label,
              type: unit.type,
              x: pt.x,
              y: pt.y,
              z: pt.z,
              length: ori.l,
              width: ori.w,
              height: unit.height,
              weight: unit.weight,
              color: unit.color,
            });
            totalWeight += unit.weight;

            // Agregar nuevos puntos candidatos
            candidatePoints.push(
              { x: pt.x + ori.l, y: pt.y, z: pt.z },
              { x: pt.x, y: pt.y, z: pt.z + ori.w },
              { x: pt.x, y: pt.y + unit.height, z: pt.z }
            );
            fit = true;
            break;
          }
        }
      }
      if (fit) break;
    }

    if (!fit) {
      unplacedCount++;
    }
  }

  const truckVolume = truck.length * truck.width * truck.height;
  const usedVolume = placed.reduce((acc, p) => acc + p.length * p.width * p.height, 0);

  return {
    placed,
    unplacedCount,
    totalWeight,
    usedVolumePct: truckVolume > 0 ? Math.round((usedVolume / truckVolume) * 100) : 0,
    overWeight: totalWeight > truck.maxWeight,
  };
}