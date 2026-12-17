import * as XLSX from 'xlsx';
import {
  CargoType,
  CargoUnit,
  CUSTOMS_PACKAGING_OPTIONS,
  isCylindricalCargoType,
} from '@/types/cargo';

const EXPORTER_COLORS = [
  '#2563eb',
  '#059669',
  '#d97706',
  '#7c3aed',
  '#0891b2',
  '#be123c',
  '#4f46e5',
  '#0d9488',
];

interface BlockColumns {
  lCol: number;
  wCol: number;
  hCol: number;
  kgCol: number;
  qtyCol: number;
}

export function formatPackageCode(index: number): string {
  return `Bulto ${String(Math.max(0, index)).padStart(2, '0')}`;
}

function resolveCargoTypeFromText(raw: string): {
  type: CargoType;
  code?: number;
} {
  const upper = raw.trim().toUpperCase();
  if (!upper) return { type: 'paleta', code: 3 };

  for (const opt of CUSTOMS_PACKAGING_OPTIONS) {
    if (upper === opt.label || upper.includes(opt.label)) {
      return { type: opt.cargoType, code: opt.code };
    }
  }

  if (upper.includes('PALLET')) return { type: 'paleta', code: 3 };
  if (upper.includes('BULTO')) return { type: 'bultos', code: 99 };
  return { type: 'paleta', code: 3 };
}

function isIgnoredLabel(text: string): boolean {
  const upper = text.trim().toUpperCase();
  if (
    !upper ||
    upper === 'M3' ||
    upper === 'M³' ||
    upper.startsWith('TOTAL') ||
    upper === 'LARGO' ||
    upper === 'ANCHO' ||
    upper === 'ALTO' ||
    upper === 'DIAMETRO' ||
    upper === 'DIÁMETRO' ||
    upper === 'KG' ||
    upper === 'UNIDAD' ||
    upper === 'MEDIDAS' ||
    upper.startsWith('LARGO ') ||
    upper.startsWith('ANCHO ') ||
    upper.startsWith('ALTO ')
  ) {
    return true;
  }
  return CUSTOMS_PACKAGING_OPTIONS.some((opt) => upper === opt.label);
}

function parseNum(val: unknown): number {
  if (typeof val === 'number') return val;
  if (val === null || val === undefined) return NaN;
  const cleaned = String(val).replace(',', '.').trim();
  if (!cleaned) return NaN;
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : NaN;
}

function toCm(value: number): number {
  return value <= 6 ? Math.round(value * 100) : Math.round(value);
}

function findHeaderBlocksInRow(row: unknown[]): BlockColumns[] {
  const blocks: BlockColumns[] = [];
  const normalized = row.map((cell) => String(cell ?? '').trim().toUpperCase());

  let i = 0;
  while (i < normalized.length) {
    if (normalized[i] === 'LARGO') {
      const lCol = i;
      let wCol = -1;
      let hCol = -1;
      let kgCol = -1;
      let qtyCol = -1;

      for (let j = lCol + 1; j <= Math.min(normalized.length - 1, lCol + 6); j++) {
        if (
          wCol === -1 &&
          (normalized[j] === 'ANCHO' ||
            normalized[j] === 'DIAMETRO' ||
            normalized[j] === 'DIÁMETRO')
        ) {
          wCol = j;
        } else if (hCol === -1 && normalized[j] === 'ALTO') {
          hCol = j;
        } else if (kgCol === -1 && (normalized[j] === 'KG' || normalized[j].includes('PESO'))) {
          kgCol = j;
        }
      }

      for (let k = lCol - 1; k >= Math.max(0, lCol - 4); k--) {
        if (
          normalized[k].includes('PALLET') ||
          normalized[k].includes('PALETA') ||
          normalized[k].includes('BULTO') ||
          normalized[k].includes('CANT') ||
          CUSTOMS_PACKAGING_OPTIONS.some((o) => normalized[k].includes(o.label))
        ) {
          qtyCol = k;
          break;
        }
      }

      if (wCol !== -1) {
        blocks.push({ lCol, wCol, hCol, kgCol, qtyCol });
        i = wCol + 1;
        continue;
      }
    }
    i++;
  }

  return blocks;
}

function detectExporterNearRow(
  rows: unknown[][],
  headerRowIdx: number,
  blockStartCol: number
): string | null {
  const searchStart = Math.max(0, headerRowIdx - 8);
  for (let r = headerRowIdx - 1; r >= searchStart; r--) {
    const row = rows[r] || [];
    const minC = Math.max(0, blockStartCol - 5);
    const maxC = Math.min(row.length - 1, blockStartCol + 4);

    for (let c = minC; c <= maxC; c++) {
      const raw = row[c];
      if (raw === null || raw === undefined) continue;
      const text = String(raw).trim();
      if (!isIgnoredLabel(text) && Number.isNaN(parseNum(text))) {
        return text;
      }
    }
  }
  return null;
}

export async function parseConsolidadoExcel(file: File): Promise<CargoUnit[]> {
  const buffer = await file.arrayBuffer();
  const workbook = XLSX.read(buffer, { type: 'array' });

  if (!workbook.SheetNames.length) {
    throw new Error('El archivo no contiene hojas de cálculo.');
  }

  const colorMap = new Map<string, string>();
  const countMap = new Map<string, number>();
  const allUnits: CargoUnit[] = [];
  let seq = 0;

  const ensureExporter = (name: string) => {
    const clean = name.trim() || 'EXPORTADOR SIN NOMBRE';
    if (!colorMap.has(clean)) {
      colorMap.set(clean, EXPORTER_COLORS[colorMap.size % EXPORTER_COLORS.length]);
    }
    return clean;
  };

  for (const sheetName of workbook.SheetNames) {
    const sheet = workbook.Sheets[sheetName];
    const rows = XLSX.utils.sheet_to_json<unknown[]>(sheet, { header: 1, defval: '' });

    const initialBlocks: { headerRow: number; block: BlockColumns }[] = [];
    for (let r = 0; r < rows.length; r++) {
      const blocks = findHeaderBlocksInRow(rows[r] || []);
      for (const b of blocks) {
        const alreadyCovered = initialBlocks.some(
          (item) => Math.abs(item.block.lCol - b.lCol) <= 1 && r > item.headerRow
        );
        if (!alreadyCovered) {
          initialBlocks.push({ headerRow: r, block: b });
        }
      }
    }

    for (const { headerRow, block } of initialBlocks) {
      const headerRowData = rows[headerRow] || [];
      const anchorCol = block.qtyCol !== -1 ? block.qtyCol : block.lCol;
      let currentExporter = ensureExporter(
        detectExporterNearRow(rows, headerRow, anchorCol) || 'EXPORTADOR SIN NOMBRE'
      );

      let currentPackaging =
        block.qtyCol !== -1
          ? resolveCargoTypeFromText(String(headerRowData[block.qtyCol] ?? ''))
          : { type: 'paleta' as CargoType, code: 3 };

      for (let nr = headerRow + 1; nr < rows.length; nr++) {
        const dataRow = rows[nr] || [];
        const rowBlocks = findHeaderBlocksInRow(dataRow);
        const matchingSubBlock = rowBlocks.find((sb) => Math.abs(sb.lCol - block.lCol) <= 1);

        if (matchingSubBlock) {
          if (matchingSubBlock.qtyCol !== -1) {
            const subKind = String(dataRow[matchingSubBlock.qtyCol] ?? '').trim();
            if (subKind) {
              currentPackaging = resolveCargoTypeFromText(subKind);
            }
          }
          const nearExp = detectExporterNearRow(rows, nr, anchorCol);
          if (nearExp) {
            currentExporter = ensureExporter(nearExp);
          }
          continue;
        }

        const checkCols = [
          block.lCol - 3,
          block.lCol - 2,
          block.lCol - 1,
          block.lCol,
        ].filter((idx) => idx >= 0 && idx < dataRow.length);

        let isTotalRow = false;
        for (const cIdx of checkCols) {
          const cellText = String(dataRow[cIdx] ?? '').trim();
          if (!cellText) continue;
          if (cellText.toUpperCase().startsWith('TOTAL')) {
            isTotalRow = true;
            continue;
          }
          if (
            cIdx < block.lCol &&
            !isIgnoredLabel(cellText) &&
            Number.isNaN(parseNum(cellText))
          ) {
            currentExporter = ensureExporter(cellText);
          }
        }

        if (block.qtyCol !== -1) {
          const rawKind = String(dataRow[block.qtyCol] ?? '').trim();
          if (rawKind && Number.isNaN(parseNum(rawKind))) {
            const upperKind = rawKind.toUpperCase();
            if (
              upperKind.includes('PALLET') ||
              upperKind.includes('BULTO') ||
              CUSTOMS_PACKAGING_OPTIONS.some((o) => upperKind.includes(o.label))
            ) {
              currentPackaging = resolveCargoTypeFromText(rawKind);
            }
          }
        }

        const lVal = parseNum(dataRow[block.lCol]);
        const wVal = parseNum(dataRow[block.wCol]);

        // Si es fila TOTALES pero NO tiene largo ni ancho, se omite.
        // Si TIENE largo y ancho (ej. exportador de 1 solo pallet como MOZAIK o MUSTAD), se importa.
        if (isTotalRow && (Number.isNaN(lVal) || Number.isNaN(wVal) || lVal <= 0 || wVal <= 0)) {
          continue;
        }

        if (!Number.isNaN(lVal) && !Number.isNaN(wVal) && lVal > 0 && wVal > 0) {
          const hVal = block.hCol !== -1 ? parseNum(dataRow[block.hCol]) : NaN;
          const kgVal = block.kgCol !== -1 ? parseNum(dataRow[block.kgCol]) : NaN;
          const qtyVal = block.qtyCol !== -1 ? parseNum(dataRow[block.qtyCol]) : NaN;

          const lengthCm = toCm(lVal);
          const cylindrical = isCylindricalCargoType(currentPackaging.type);

          const diameterCm = cylindrical ? toCm(wVal) : undefined;
          const widthCm = toCm(wVal);
          const heightCm = cylindrical
            ? toCm(wVal)
            : !Number.isNaN(hVal) && hVal >= 0
              ? toCm(hVal)
              : 100;

          const weightKg = !Number.isNaN(kgVal) ? Number(kgVal.toFixed(3)) : 0;
          const qty = !Number.isNaN(qtyVal) && qtyVal > 0 ? Math.floor(qtyVal) : 1;
          const color = colorMap.get(currentExporter)!;

          for (let q = 0; q < qty; q++) {
            seq += 1;
            const nextIdx = (countMap.get(currentExporter) || 0) + 1;
            countMap.set(currentExporter, nextIdx);

            allUnits.push({
              uid: `xls-${seq}-${nextIdx}`,
              exporter: currentExporter,
              code: formatPackageCode(nextIdx),
              type: currentPackaging.type,
              packagingCode: currentPackaging.code,
              length: lengthCm,
              width: widthCm,
              height: heightCm,
              diameter: diameterCm,
              weight: weightKg,
              stackable: true,
              color,
              placed: false,
              x: 0,
              y: 0,
              z: 0,
            });
          }
        }
      }
    }
  }

  if (!allUnits.length) {
    throw new Error('No se encontraron bultos con largo y ancho/diámetro válidos en la planilla.');
  }

  return allUnits;
}