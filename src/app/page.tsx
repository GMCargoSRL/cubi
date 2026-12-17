'use client';

import React, { useMemo, useRef, useState } from 'react';
import * as XLSX from 'xlsx';
import {
  Box,
  Layers,
  Plus,
  Trash2,
  AlertTriangle,
  Grid,
  Move,
  RotateCw,
  Undo2,
  Magnet,
  X,
  FileSpreadsheet,
  Table2,
  Download,
  Upload,
  Check,
  Pencil,
  ChevronDown,
  ChevronRight,
  ArrowRightLeft,
} from 'lucide-react';
import {
  CargoType,
  CargoUnit,
  CUSTOMS_PACKAGING_OPTIONS,
  getPackagingByType,
  GridMode,
  isCylindricalCargoType,
  STANDARD_PALLET_GRID,
  TruckDimensions,
  TruckTab,
  VEHICLE_PRESETS,
  VehicleModel,
} from '@/types/cargo';
import { findFirstFreeSpot, resolveValidPosition } from '@/lib/collision';
import { formatPackageCode, parseConsolidadoExcel } from '@/lib/excelCargoParser';
import CargoViewer3D from '@/components/CargoViewer3D';
import CargoViewer2D from '@/components/CargoViewer2D';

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

interface ConsolidadoRow {
  id: string;
  exporter: string;
  type: CargoType;
  quantityText: string;
  lengthText: string;
  widthText: string;
  heightText: string;
  diameterText: string;
  weightText: string;
  stackable: boolean;
}

type TruckNumericField = 'length' | 'width' | 'height' | 'maxWeight';

function parseDecimalInput(text: string): number {
  const cleaned = text.replace(',', '.').trim();
  if (!cleaned) return NaN;
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : NaN;
}

function formatNumberForInput(n: number): string {
  if (!Number.isFinite(n)) return '';
  if (n === 0) return '0';
  return String(n).replace('.', ',');
}

function computeRowVolumeM3(row: ConsolidadoRow): number {
  const qty = parseDecimalInput(row.quantityText);
  const l = parseDecimalInput(row.lengthText);
  if (Number.isNaN(qty) || qty <= 0 || Number.isNaN(l) || l <= 0) return 0;

  if (isCylindricalCargoType(row.type)) {
    const d = parseDecimalInput(row.diameterText);
    if (Number.isNaN(d) || d <= 0) return 0;
    const radius = d / 2;
    const cm3 = Math.PI * radius * radius * l * qty;
    return cm3 / 1_000_000;
  }

  const w = parseDecimalInput(row.widthText);
  const h = parseDecimalInput(row.heightText);
  if (Number.isNaN(w) || w <= 0 || Number.isNaN(h) || h <= 0) return 0;
  return (l * w * h * qty) / 1_000_000;
}

const INITIAL_EMPTY_ROW: ConsolidadoRow = {
  id: 'row-initial-1',
  exporter: '',
  type: 'paleta',
  quantityText: '',
  lengthText: '',
  widthText: '',
  heightText: '',
  diameterText: '',
  weightText: '',
  stackable: true,
};

const DEFAULT_TABS: TruckTab[] = [
  {
    id: 'tab-1',
    title: 'Camión 1',
    vehicleModel: 'furgon',
    truck: { ...VEHICLE_PRESETS.furgon.dimensions },
    units: [],
    selectedUid: null,
  },
];

export default function HomePage() {
  const [viewMode, setViewMode] = useState<'3d' | '2d'>('3d');
  const [gridMode, setGridMode] = useState<GridMode>('grid');
  const [snapToNeighbors, setSnapToNeighbors] = useState<boolean>(true);
  const [isSheetOpen, setIsSheetOpen] = useState<boolean>(false);
  const [sheetRows, setSheetRows] = useState<ConsolidadoRow[]>([INITIAL_EMPTY_ROW]);
  const [expandedSheetExporters, setExpandedSheetExporters] = useState<Record<string, boolean>>({});
  const [pullSourceTabId, setPullSourceTabId] = useState<string>('');
  const [bulkTargetTabByExporter, setBulkTargetTabByExporter] = useState<Record<string, string>>({});
  const [editingTabId, setEditingTabId] = useState<string | null>(null);
  const [editingTabTitle, setEditingTabTitle] = useState<string>('');
  const [expandedExporters, setExpandedExporters] = useState<Record<string, boolean>>({});
  const [spaceNotice, setSpaceNotice] = useState<string | null>(null);
  const [truckInputs, setTruckInputs] = useState<Record<TruckNumericField, string>>({
    length: formatNumberForInput(VEHICLE_PRESETS.furgon.dimensions.length),
    width: formatNumberForInput(VEHICLE_PRESETS.furgon.dimensions.width),
    height: formatNumberForInput(VEHICLE_PRESETS.furgon.dimensions.height),
    maxWeight: formatNumberForInput(VEHICLE_PRESETS.furgon.dimensions.maxWeight),
  });
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const sessionInputRef = useRef<HTMLInputElement | null>(null);
  const seqRef = useRef<number>(1);

  const nextId = (prefix: string) => {
    seqRef.current += 1;
    return `${prefix}-${seqRef.current}`;
  };

  const notifyNoSpace = (label?: string) => {
    setSpaceNotice(
      label
        ? `No es posible subir ${label} porque no hay más espacio disponible en la unidad.`
        : 'No es posible subir el bulto porque no hay más espacio disponible en la unidad.'
    );
  };

  const makeRow = (exporter = ''): ConsolidadoRow => ({
    id: nextId('row'),
    exporter,
    type: 'paleta',
    quantityText: '',
    lengthText: '',
    widthText: '',
    heightText: '',
    diameterText: '',
    weightText: '',
    stackable: true,
  });

  const [tabs, setTabs] = useState<TruckTab[]>(DEFAULT_TABS);
  const [activeTabId, setActiveTabId] = useState<string>('tab-1');

  const exportSessionJson = () => {
    const payload = JSON.stringify(
      {
        exportedAt: new Date().toISOString(),
        tabs,
        activeTabId,
        gridMode,
        snapToNeighbors,
      },
      null,
      2
    );
    const blob = new Blob([payload], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `estiba-gm-cargo-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleImportSessionJson = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = JSON.parse(text) as {
        tabs?: TruckTab[];
        activeTabId?: string;
        gridMode?: GridMode;
        snapToNeighbors?: boolean;
      };
      if (!Array.isArray(parsed.tabs) || parsed.tabs.length === 0) {
        throw new Error('Archivo de sesión inválido.');
      }
      setTabs(parsed.tabs);
      const nextActive =
        parsed.tabs.find((t) => t.id === parsed.activeTabId) || parsed.tabs[0];
      setActiveTabId(nextActive.id);
      setTruckInputs({
        length: formatNumberForInput(nextActive.truck.length),
        width: formatNumberForInput(nextActive.truck.width),
        height: formatNumberForInput(nextActive.truck.height),
        maxWeight: formatNumberForInput(nextActive.truck.maxWeight),
      });
      if (parsed.gridMode === 'grid' || parsed.gridMode === 'free') {
        setGridMode(parsed.gridMode);
      }
      if (typeof parsed.snapToNeighbors === 'boolean') {
        setSnapToNeighbors(parsed.snapToNeighbors);
      }
      setSpaceNotice(null);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'No se pudo cargar el archivo.';
      alert(`Error al importar respaldo: ${msg}`);
    } finally {
      e.target.value = '';
    }
  };

  const activeTab = useMemo(
    () => tabs.find((t) => t.id === activeTabId) || tabs[0],
    [tabs, activeTabId]
  );

  const syncTruckInputsFromDimensions = (dims: TruckDimensions) => {
    setTruckInputs({
      length: formatNumberForInput(dims.length),
      width: formatNumberForInput(dims.width),
      height: formatNumberForInput(dims.height),
      maxWeight: formatNumberForInput(dims.maxWeight),
    });
  };

  const updateActiveTab = (updater: (tab: TruckTab) => TruckTab) => {
    setTabs((prev) => prev.map((t) => (t.id === activeTabId ? updater(t) : t)));
  };

  const selectTab = (tab: TruckTab) => {
    setActiveTabId(tab.id);
    setSpaceNotice(null);
    syncTruckInputsFromDimensions(tab.truck);
  };

  const toggleExporterAccordion = (exporterName: string) => {
    setExpandedExporters((prev) => ({
      ...prev,
      [exporterName]: !prev[exporterName],
    }));
  };

  const toggleSheetExporter = (exporterName: string) => {
    setExpandedSheetExporters((prev) => ({
      ...prev,
      [exporterName]: !prev[exporterName],
    }));
  };

  const startRenameTab = (tab: TruckTab, e?: React.MouseEvent) => {
    e?.stopPropagation();
    setEditingTabId(tab.id);
    setEditingTabTitle(tab.title);
  };

  const commitRenameTab = (tabId: string) => {
    const trimmed = editingTabTitle.trim();
    if (trimmed) {
      setTabs((prev) =>
        prev.map((t) => (t.id === tabId ? { ...t, title: trimmed } : t))
      );
    }
    setEditingTabId(null);
  };

  const addTab = () => {
    const nextNumber = tabs.length + 1;
    const newId = nextId('tab');
    const nextDims = { ...VEHICLE_PRESETS.carreta.dimensions };
    const newTab: TruckTab = {
      id: newId,
      title: `Camión ${nextNumber}`,
      vehicleModel: 'carreta',
      truck: nextDims,
      units: [],
      selectedUid: null,
    };
    setTabs((prev) => [...prev, newTab]);
    setActiveTabId(newId);
    setSpaceNotice(null);
    syncTruckInputsFromDimensions(nextDims);
    setEditingTabId(newId);
    setEditingTabTitle(newTab.title);
  };

  const closeTab = (e: React.MouseEvent, tabId: string) => {
    e.stopPropagation();
    if (tabs.length === 1) return;
    const idx = tabs.findIndex((t) => t.id === tabId);
    const remaining = tabs.filter((t) => t.id !== tabId);
    setTabs(remaining);
    if (activeTabId === tabId) {
      const nextTab = remaining[Math.max(0, idx - 1)];
      setActiveTabId(nextTab.id);
      syncTruckInputsFromDimensions(nextTab.truck);
    }
  };

  const moveUnitToTab = (uid: string, targetTabId: string) => {
    if (!targetTabId || targetTabId === activeTabId) return;
    setTabs((prev) => {
      const sourceTab = prev.find((t) => t.id === activeTabId);
      const targetTab = prev.find((t) => t.id === targetTabId);
      if (!sourceTab || !targetTab) return prev;
      const unitToMove = sourceTab.units.find((u) => u.uid === uid);
      if (!unitToMove) return prev;

      const resetUnit: CargoUnit = {
        ...unitToMove,
        placed: false,
        x: 0,
        y: 0,
        z: 0,
      };

      return prev.map((t) => {
        if (t.id === sourceTab.id) {
          return {
            ...t,
            selectedUid: t.selectedUid === uid ? null : t.selectedUid,
            units: t.units.filter((u) => u.uid !== uid),
          };
        }
        if (t.id === targetTab.id) {
          return {
            ...t,
            units: [...t.units, resetUnit],
          };
        }
        return t;
      });
    });
    setSpaceNotice(null);
  };

  const moveExporterToTab = (exporterName: string, targetTabId: string) => {
    if (!targetTabId || targetTabId === activeTabId) return;
    setTabs((prev) => {
      const sourceTab = prev.find((t) => t.id === activeTabId);
      const targetTab = prev.find((t) => t.id === targetTabId);
      if (!sourceTab || !targetTab) return prev;

      const movingUnits = sourceTab.units.filter((u) => u.exporter === exporterName);
      if (!movingUnits.length) return prev;

      const movingSet = new Set(movingUnits.map((u) => u.uid));
      const resetUnits: CargoUnit[] = movingUnits.map((u) => ({
        ...u,
        placed: false,
        x: 0,
        y: 0,
        z: 0,
      }));

      return prev.map((t) => {
        if (t.id === sourceTab.id) {
          return {
            ...t,
            selectedUid: t.selectedUid && movingSet.has(t.selectedUid) ? null : t.selectedUid,
            units: t.units.filter((u) => !movingSet.has(u.uid)),
          };
        }
        if (t.id === targetTab.id) {
          return {
            ...t,
            units: [...t.units, ...resetUnits],
          };
        }
        return t;
      });
    });
    setSpaceNotice(null);
  };

  const placeExporterInCurrentTruck = (exporterName: string) => {
    const pending = activeTab.units.filter((u) => u.exporter === exporterName && !u.placed);
    if (!pending.length) return;

    const alreadyPlaced = [...activeTab.units.filter((u) => u.placed)];
    const newlyPlacedMap = new Map<string, { x: number; y: number; z: number }>();
    let blockedCount = 0;

    for (const unit of pending) {
      const spot = findFirstFreeSpot(unit, alreadyPlaced, activeTab.truck, gridMode);
      if (!spot) {
        blockedCount += 1;
        continue;
      }
      newlyPlacedMap.set(unit.uid, spot);
      alreadyPlaced.push({ ...unit, placed: true, ...spot });
    }

    if (blockedCount > 0) {
      setSpaceNotice(
        `No entraron ${blockedCount} bultos de ${exporterName} porque no hay más espacio disponible en la unidad.`
      );
    } else {
      setSpaceNotice(null);
    }

    updateActiveTab((tab) => ({
      ...tab,
      units: tab.units.map((u) => {
        const spot = newlyPlacedMap.get(u.uid);
        return spot ? { ...u, placed: true, ...spot } : u;
      }),
    }));
  };

  const unplaceExporterFromCurrentTruck = (exporterName: string) => {
    setSpaceNotice(null);
    updateActiveTab((tab) => ({
      ...tab,
      units: tab.units.map((u) =>
        u.exporter === exporterName && u.placed ? { ...u, placed: false, x: 0, y: 0, z: 0 } : u
      ),
    }));
  };

  const pullUnitsFromOtherTab = (sourceTabId: string, onlyUnplaced = true) => {
    if (!sourceTabId || sourceTabId === activeTabId) return;
    setTabs((prev) => {
      const source = prev.find((t) => t.id === sourceTabId);
      const target = prev.find((t) => t.id === activeTabId);
      if (!source || !target) return prev;

      const toMove = onlyUnplaced ? source.units.filter((u) => !u.placed) : source.units;
      if (!toMove.length) return prev;

      const moveSet = new Set(toMove.map((u) => u.uid));
      const resetUnits: CargoUnit[] = toMove.map((u) => ({
        ...u,
        placed: false,
        x: 0,
        y: 0,
        z: 0,
      }));

      return prev.map((t) => {
        if (t.id === sourceTabId) {
          return {
            ...t,
            selectedUid: t.selectedUid && moveSet.has(t.selectedUid) ? null : t.selectedUid,
            units: t.units.filter((u) => !moveSet.has(u.uid)),
          };
        }
        if (t.id === activeTabId) {
          return {
            ...t,
            units: [...t.units, ...resetUnits],
          };
        }
        return t;
      });
    });
    setSpaceNotice(null);
  };

  const handleExcelUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const importedUnits = await parseConsolidadoExcel(file);
      setExpandedExporters({});
      setExpandedSheetExporters({});
      setSpaceNotice(null);
      setTabs((prev) =>
        prev.map((tab) =>
          tab.id === activeTabId
            ? {
                ...tab,
                units: [...tab.units, ...importedUnits],
                selectedUid: null,
              }
            : tab
        )
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'No se pudo leer el archivo.';
      alert(`Error al importar planilla: ${msg}`);
    } finally {
      e.target.value = '';
    }
  };

  const handleModelChange = (nextModel: VehicleModel) => {
    const nextDims = { ...VEHICLE_PRESETS[nextModel].dimensions };
    updateActiveTab((tab) => ({
      ...tab,
      vehicleModel: nextModel,
      truck: nextDims,
    }));
    syncTruckInputsFromDimensions(nextDims);
  };

  const handleTruckTextChange = (field: TruckNumericField, rawValue: string) => {
    setTruckInputs((prev) => ({ ...prev, [field]: rawValue }));
    const parsed = parseDecimalInput(rawValue);
    updateActiveTab((tab) => ({
      ...tab,
      truck: {
        ...tab.truck,
        [field]: Number.isFinite(parsed) ? parsed : 0,
      },
    }));
  };

  const openSheetFromCurrentUnits = () => {
    setExpandedSheetExporters({});
    if (activeTab.units.length > 0) {
      const grouped = new Map<string, ConsolidadoRow[]>();
      for (const u of activeTab.units) {
        const isCyl = isCylindricalCargoType(u.type);
        const key = `${u.exporter}|${u.type}|${u.length}|${u.width}|${u.height}|${u.diameter ?? ''}|${u.weight}|${u.stackable}`;
        const list = grouped.get(key) || [];
        if (list.length > 0) {
          const currentQty = parseDecimalInput(list[0].quantityText) || 1;
          list[0].quantityText = String(currentQty + 1);
        } else {
          grouped.set(key, [
            {
              id: nextId('sheet-row'),
              exporter: u.exporter,
              type: u.type,
              quantityText: '1',
              lengthText: formatNumberForInput(u.length),
              widthText: isCyl ? '' : formatNumberForInput(u.width),
              heightText: isCyl ? '' : formatNumberForInput(u.height),
              diameterText: isCyl ? formatNumberForInput(u.diameter ?? u.width) : '',
              weightText: formatNumberForInput(u.weight),
              stackable: u.stackable,
            },
          ]);
        }
      }
      setSheetRows(Array.from(grouped.values()).flat());
    } else {
      setSheetRows([makeRow()]);
    }
    setIsSheetOpen(true);
  };

  const updateSheetRow = (id: string, patch: Partial<ConsolidadoRow>) => {
    setSheetRows((prev) => prev.map((r) => (r.id === id ? { ...r, ...patch } : r)));
  };

  const removeSheetRow = (id: string) => {
    setSheetRows((prev) => (prev.length === 1 ? [makeRow()] : prev.filter((r) => r.id !== id)));
  };

  const addSheetRowForExporter = (exporter = '') => {
    setSheetRows((prev) => [...prev, makeRow(exporter)]);
    if (exporter) {
      setExpandedSheetExporters((prev) => ({
        ...prev,
        [exporter.trim().toUpperCase()]: true,
      }));
    }
  };

  const applySheetToTruck = (replaceExisting: boolean) => {
    const validRows = sheetRows.filter((r) => {
      const qty = parseDecimalInput(r.quantityText);
      const l = parseDecimalInput(r.lengthText);
      if (Number.isNaN(qty) || qty <= 0 || Number.isNaN(l) || l <= 0) return false;
      if (isCylindricalCargoType(r.type)) {
        const d = parseDecimalInput(r.diameterText);
        return !Number.isNaN(d) && d > 0;
      }
      const w = parseDecimalInput(r.widthText);
      const h = parseDecimalInput(r.heightText);
      return !Number.isNaN(w) && w > 0 && !Number.isNaN(h) && h > 0;
    });

    if (!validRows.length) return;

    setExpandedExporters({});
    setSpaceNotice(null);

    setTabs((prev) =>
      prev.map((tab) => {
        if (tab.id !== activeTabId) return tab;
        const baseUnits = replaceExisting ? [] : tab.units;
        const colorMap = new Map<string, string>();
        const countMap = new Map<string, number>();

        for (const u of baseUnits) {
          if (!colorMap.has(u.exporter)) colorMap.set(u.exporter, u.color);
          countMap.set(u.exporter, (countMap.get(u.exporter) || 0) + 1);
        }

        const generated: CargoUnit[] = [];
        for (const r of validRows) {
          const expName = r.exporter.trim().toUpperCase() || 'EXPORTADOR SIN NOMBRE';
          if (!colorMap.has(expName)) {
            colorMap.set(expName, EXPORTER_COLORS[colorMap.size % EXPORTER_COLORS.length]);
          }
          const color = colorMap.get(expName)!;
          const qty = Math.max(1, Math.floor(parseDecimalInput(r.quantityText)));
          const lCm = Math.round(parseDecimalInput(r.lengthText));
          const cyl = isCylindricalCargoType(r.type);
          const diamCm = cyl ? Math.round(parseDecimalInput(r.diameterText)) : undefined;
          const wCm = cyl ? diamCm! : Math.round(parseDecimalInput(r.widthText));
          const hCm = cyl ? diamCm! : Math.round(parseDecimalInput(r.heightText));
          const rawWeight = parseDecimalInput(r.weightText);
          const weightKg = !Number.isNaN(rawWeight) && rawWeight >= 0 ? rawWeight : 0;
          const pkg = getPackagingByType(r.type);

          for (let i = 0; i < qty; i++) {
            const nextIdx = (countMap.get(expName) || 0) + 1;
            countMap.set(expName, nextIdx);
            generated.push({
              uid: nextId(`${expName}-unit`),
              exporter: expName,
              code: formatPackageCode(nextIdx),
              type: r.type,
              packagingCode: pkg.code,
              length: lCm,
              width: wCm,
              height: hCm,
              diameter: diamCm,
              weight: weightKg,
              stackable: r.stackable,
              color,
              placed: false,
              x: 0,
              y: 0,
              z: 0,
            });
          }
        }

        return {
          ...tab,
          units: [...baseUnits, ...generated],
          selectedUid: null,
        };
      })
    );

    setIsSheetOpen(false);
  };

  const exportSheetAsXlsx = () => {
    const dataForExcel = sheetRows
      .filter((r) => {
        const qty = parseDecimalInput(r.quantityText);
        const l = parseDecimalInput(r.lengthText);
        if (Number.isNaN(qty) || qty <= 0 || Number.isNaN(l) || l <= 0) return false;
        if (isCylindricalCargoType(r.type)) {
          const d = parseDecimalInput(r.diameterText);
          return !Number.isNaN(d) && d > 0;
        }
        const w = parseDecimalInput(r.widthText);
        const h = parseDecimalInput(r.heightText);
        return !Number.isNaN(w) && w > 0 && !Number.isNaN(h) && h > 0;
      })
      .map((r) => {
        const qty = Math.max(1, Math.floor(parseDecimalInput(r.quantityText)));
        const lCm = parseDecimalInput(r.lengthText);
        const cyl = isCylindricalCargoType(r.type);
        const diamCm = cyl ? parseDecimalInput(r.diameterText) : undefined;
        const wCm = cyl ? diamCm! : parseDecimalInput(r.widthText);
        const hCm = cyl ? diamCm! : parseDecimalInput(r.heightText);
        const weightU = parseDecimalInput(r.weightText);
        const pkg = getPackagingByType(r.type);
        const totalM3 = Number(computeRowVolumeM3(r).toFixed(4));
        const totalKg = Number(((Number.isNaN(weightU) ? 0 : weightU) * qty).toFixed(3));

        return {
          EXPORTADOR: r.exporter.trim().toUpperCase() || 'EXPORTADOR SIN NOMBRE',
          COD_EMBALAJE: pkg.code,
          EMBALAJE: pkg.label,
          CANTIDAD: qty,
          LARGO_M: Number((lCm / 100).toFixed(2)),
          ANCHO_O_DIAM_M: Number((wCm / 100).toFixed(2)),
          ALTO_M: cyl ? '-' : Number((hCm / 100).toFixed(2)),
          APILABLE: r.stackable ? 'SI' : 'NO',
          M3_TOTAL: totalM3,
          KG_TOTAL: totalKg,
        };
      });

    if (!dataForExcel.length) return;
    const ws = XLSX.utils.json_to_sheet(dataForExcel);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Consolidado');
    XLSX.writeFile(wb, `consolidado-${activeTab.title.toLowerCase().replace(/\s+/g, '-')}.xlsx`);
  };

  const sheetSummary = useMemo(() => {
    let totalUnits = 0;
    let totalM3 = 0;
    let totalKg = 0;
    for (const r of sheetRows) {
      const qty = parseDecimalInput(r.quantityText);
      const w = parseDecimalInput(r.weightText);
      if (!Number.isNaN(qty) && qty > 0) {
        totalUnits += Math.floor(qty);
        totalM3 += computeRowVolumeM3(r);
        if (!Number.isNaN(w) && w > 0) {
          totalKg += w * Math.floor(qty);
        }
      }
    }
    return {
      totalUnits,
      totalM3: Number(totalM3.toFixed(3)),
      totalKg: Number(totalKg.toFixed(3)),
    };
  }, [sheetRows]);

  const toggleUnitStackable = (uid: string) => {
    updateActiveTab((tab) => ({
      ...tab,
      units: tab.units.map((u) => (u.uid === uid ? { ...u, stackable: !u.stackable } : u)),
    }));
  };

  const quickPlaceUnit = (uid: string) => {
    const target = activeTab.units.find((u) => u.uid === uid);
    if (!target) return;
    const others = activeTab.units.filter((u) => u.placed && u.uid !== uid);
    const spot = findFirstFreeSpot(target, others, activeTab.truck, gridMode);

    if (!spot) {
      notifyNoSpace(target.code);
      return;
    }

    setSpaceNotice(null);
    updateActiveTab((tab) => ({
      ...tab,
      selectedUid: uid,
      units: tab.units.map((u) => (u.uid === uid ? { ...u, placed: true, ...spot } : u)),
    }));
  };

  const handleDropFromList = (uid: string, rawX: number, rawY: number, rawZ: number) => {
    const target = activeTab.units.find((u) => u.uid === uid);
    if (!target) return;
    const others = activeTab.units.filter((u) => u.placed && u.uid !== uid);

    let resolved = resolveValidPosition(
      target,
      rawX,
      rawY,
      rawZ,
      others,
      activeTab.truck,
      gridMode,
      snapToNeighbors
    );

    if (!resolved) {
      resolved = findFirstFreeSpot(target, others, activeTab.truck, gridMode);
    }

    if (!resolved) {
      notifyNoSpace(target.code);
      return;
    }

    setSpaceNotice(null);
    updateActiveTab((tab) => ({
      ...tab,
      selectedUid: uid,
      units: tab.units.map((u) => (u.uid === uid ? { ...u, placed: true, ...resolved! } : u)),
    }));
  };

  const handleDragExisting = (uid: string, rawX: number, rawY: number, rawZ: number) => {
    const target = activeTab.units.find((u) => u.uid === uid);
    if (!target) return;
    const others = activeTab.units.filter((u) => u.placed && u.uid !== uid);

    const resolved = resolveValidPosition(
      target,
      rawX,
      rawY,
      rawZ,
      others,
      activeTab.truck,
      gridMode,
      snapToNeighbors
    );

    if (!resolved) return;

    updateActiveTab((tab) => ({
      ...tab,
      units: tab.units.map((u) => (u.uid === uid ? { ...u, placed: true, ...resolved } : u)),
    }));
  };

  const unplaceUnit = (uid: string) => {
    setSpaceNotice(null);
    updateActiveTab((tab) => ({
      ...tab,
      selectedUid: tab.selectedUid === uid ? null : tab.selectedUid,
      units: tab.units.map((u) => (u.uid === uid ? { ...u, placed: false, x: 0, y: 0, z: 0 } : u)),
    }));
  };

  const rotateSelectedUnit = () => {
    updateActiveTab((tab) => {
      if (!tab.selectedUid) return tab;
      return {
        ...tab,
        units: tab.units.map((u) => {
          if (u.uid !== tab.selectedUid) return u;
          const nextL = u.width;
          const nextW = u.length;
          const others = tab.units.filter((other) => other.placed && other.uid !== u.uid);
          const resolved = resolveValidPosition(
            { ...u, length: nextL, width: nextW },
            u.x,
            u.y,
            u.z,
            others,
            tab.truck,
            gridMode,
            snapToNeighbors
          );
          if (!resolved) return u;
          return { ...u, length: nextL, width: nextW, ...resolved };
        }),
      };
    });
  };

  const removeUnit = (uid: string) => {
    updateActiveTab((tab) => ({
      ...tab,
      selectedUid: tab.selectedUid === uid ? null : tab.selectedUid,
      units: tab.units.filter((u) => u.uid !== uid),
    }));
  };

  const groupedByExporter = useMemo(() => {
    const map = new Map<string, { color: string; items: CargoUnit[] }>();
    for (const unit of activeTab.units) {
      if (!map.has(unit.exporter)) {
        map.set(unit.exporter, { color: unit.color, items: [] });
      }
      map.get(unit.exporter)!.items.push(unit);
    }
    return Array.from(map.entries());
  }, [activeTab.units]);

  const groupedSheetRows = useMemo(() => {
    const map = new Map<string, ConsolidadoRow[]>();
    for (const r of sheetRows) {
      const key = r.exporter.trim().toUpperCase() || 'EXPORTADOR SIN NOMBRE';
      if (!map.has(key)) map.set(key, []);
      map.get(key)!.push(r);
    }
    return Array.from(map.entries());
  }, [sheetRows]);

  const placedUnits = activeTab.units.filter((u) => u.placed);
  const totalWeight = activeTab.units.reduce((acc, u) => acc + u.weight, 0);
  const placedWeight = placedUnits.reduce((acc, u) => acc + u.weight, 0);
  const truckVolume = activeTab.truck.length * activeTab.truck.width * activeTab.truck.height;
  const usedVolume = placedUnits.reduce((acc, u) => {
    if (isCylindricalCargoType(u.type)) {
      const d = u.diameter ?? u.width;
      const r = d / 2;
      return acc + Math.PI * r * r * u.length;
    }
    return acc + u.length * u.width * u.height;
  }, 0);
  const usedVolumePct = truckVolume > 0 ? Math.round((usedVolume / truckVolume) * 100) : 0;
  const unplacedCount = activeTab.units.length - placedUnits.length;
  const overWeight = totalWeight > activeTab.truck.maxWeight;
  const selectedUnit = activeTab.units.find((u) => u.uid === activeTab.selectedUid) || null;
  const otherTabs = tabs.filter((t) => t.id !== activeTab.id);

  return (
    <main
      onContextMenu={(e) => {
        e.preventDefault();
      }}
      onMouseDown={(e) => {
        if (e.button === 2) {
          (window as unknown as { __rightClickDragging?: boolean }).__rightClickDragging = true;
        }
      }}
      onMouseUp={(e) => {
        if (e.button === 2) {
          (window as unknown as { __rightClickDragging?: boolean }).__rightClickDragging = false;
        }
      }}
      className="min-h-screen bg-slate-100 p-5 text-slate-900"
    >
      <div className="mx-auto max-w-[1440px] space-y-5">
        <header className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 pb-4">
          <div>
            <h1 className="text-xl font-semibold tracking-tight">Planificador de Estiba</h1>
            <p className="text-xs text-slate-500">
              Grilla pallet: {STANDARD_PALLET_GRID.stepWidth} cm ancho (lado a lado) ·{' '}
              {STANDARD_PALLET_GRID.stepLength} cm avance a lo largo ·{' '}
              {STANDARD_PALLET_GRID.stepHeight} cm alto
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-1.5 rounded-lg border border-slate-200 bg-white p-1">
            {tabs.map((tab) => {
              const isActive = tab.id === activeTab.id;
              const isEditing = editingTabId === tab.id;
              return (
                <div
                  key={tab.id}
                  onClick={() => selectTab(tab)}
                  onDoubleClick={() => startRenameTab(tab)}
                  className={`flex cursor-pointer items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition ${
                    isActive ? 'bg-slate-900 text-white' : 'text-slate-600 hover:bg-slate-100'
                  }`}
                >
                  {isEditing ? (
                    <input
                      type="text"
                      autoFocus
                      value={editingTabTitle}
                      onClick={(e) => e.stopPropagation()}
                      onChange={(e) => setEditingTabTitle(e.target.value)}
                      onBlur={() => commitRenameTab(tab.id)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') commitRenameTab(tab.id);
                        if (e.key === 'Escape') setEditingTabId(null);
                      }}
                      className="w-36 rounded bg-white px-1.5 py-0.5 text-xs text-slate-900 outline-none"
                    />
                  ) : (
                    <>
                      <span>{tab.title}</span>
                      <button
                        type="button"
                        title="Renombrar camión (chofer, patente, documento)"
                        onClick={(e) => startRenameTab(tab, e)}
                        className={`rounded p-0.5 ${
                          isActive ? 'hover:bg-slate-700' : 'hover:bg-slate-200'
                        }`}
                      >
                        <Pencil className="h-3 w-3" />
                      </button>
                    </>
                  )}
                  {tabs.length > 1 && (
                    <button
                      type="button"
                      onClick={(e) => closeTab(e, tab.id)}
                      className={`rounded p-0.5 ${
                        isActive ? 'hover:bg-slate-700' : 'hover:bg-slate-200'
                      }`}
                    >
                      <X className="h-3 w-3" />
                    </button>
                  )}
                </div>
              );
            })}
            <button
              type="button"
              onClick={addTab}
              className="flex items-center gap-1 rounded-md px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100"
            >
              <Plus className="h-3.5 w-3.5" /> Nuevo camión
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={openSheetFromCurrentUnits}
              className="flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-800 hover:bg-slate-50"
            >
              <Table2 className="h-3.5 w-3.5 text-blue-600" /> Planilla consolidado
            </button>

            <input
              ref={fileInputRef}
              type="file"
              accept=".xlsx,.xls,.csv"
              onChange={handleExcelUpload}
              className="hidden"
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="flex items-center gap-1.5 rounded-lg border border-emerald-600 bg-emerald-50 px-3 py-1.5 text-xs font-medium text-emerald-800 hover:bg-emerald-100"
            >
              <FileSpreadsheet className="h-3.5 w-3.5" /> Importar planilla
            </button>

            <button
              type="button"
              onClick={exportSessionJson}
              title="Guardar copia de sesión (.json) para pasar a otro compañero"
              className="flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              <Download className="h-3.5 w-3.5" /> Guardar sesión
            </button>

            <input
              ref={sessionInputRef}
              type="file"
              accept=".json"
              onChange={handleImportSessionJson}
              className="hidden"
            />
            <button
              type="button"
              onClick={() => sessionInputRef.current?.click()}
              title="Abrir sesión guardada (.json)"
              className="flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              <Upload className="h-3.5 w-3.5" /> Abrir sesión
            </button>

            <button
              type="button"
              onClick={() => setSnapToNeighbors((v) => !v)}
              className={`flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium transition ${
                snapToNeighbors
                  ? 'border-blue-600 bg-blue-50 text-blue-800'
                  : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
              }`}
            >
              <Magnet className="h-3.5 w-3.5" />
              {snapToNeighbors ? 'Pegar a bultos: ON' : 'Pegar a bultos: OFF (Espacio libre)'}
            </button>

            <div className="flex rounded-lg border border-slate-200 bg-white p-1">
              <button
                onClick={() => setGridMode('grid')}
                className={`flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-medium ${
                  gridMode === 'grid'
                    ? 'bg-slate-900 text-white'
                    : 'text-slate-600 hover:bg-slate-100'
                }`}
              >
                <Grid className="h-3.5 w-3.5" /> Grilla Pallet
              </button>
              <button
                onClick={() => setGridMode('free')}
                className={`flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-medium ${
                  gridMode === 'free'
                    ? 'bg-slate-900 text-white'
                    : 'text-slate-600 hover:bg-slate-100'
                }`}
              >
                <Move className="h-3.5 w-3.5" /> Libre
              </button>
            </div>

            <div className="flex rounded-lg border border-slate-200 bg-white p-1">
              <button
                onClick={() => setViewMode('3d')}
                className={`flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium ${
                  viewMode === '3d' ? 'bg-slate-900 text-white' : 'text-slate-600 hover:bg-slate-100'
                }`}
              >
                <Box className="h-3.5 w-3.5" /> 3D
              </button>
              <button
                onClick={() => setViewMode('2d')}
                className={`flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium ${
                  viewMode === '2d' ? 'bg-slate-900 text-white' : 'text-slate-600 hover:bg-slate-100'
                }`}
              >
                <Layers className="h-3.5 w-3.5" /> 2D
              </button>
            </div>
          </div>
        </header>

        <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
          <aside className="space-y-4 lg:col-span-3">
            <section className="rounded-lg border border-slate-200 bg-white p-4">
              <h2 className="mb-3 text-xs font-semibold uppercase tracking-wider text-slate-500">
                Modelo y medidas de la unidad
              </h2>
              <div className="mb-3">
                <label className="text-xs text-slate-600">
                  Tipo de unidad
                  <select
                    value={activeTab.vehicleModel}
                    onChange={(e) => handleModelChange(e.target.value as VehicleModel)}
                    className="mt-1 w-full rounded border border-slate-300 bg-white px-2 py-1.5 text-sm font-medium"
                  >
                    <option value="furgon">Furgón / Sider</option>
                    <option value="carreta">Carreta (Baranda + Arcos/Lona)</option>
                    <option value="ford915">Ford 915 (Rígido)</option>
                  </select>
                </label>
              </div>
              <div className="grid grid-cols-2 gap-2.5">
                <label className="text-xs text-slate-600">
                  Largo (cm)
                  <input
                    type="text"
                    inputMode="decimal"
                    value={truckInputs.length}
                    onChange={(e) => handleTruckTextChange('length', e.target.value)}
                    className="mt-1 w-full rounded border border-slate-300 px-2 py-1 text-sm"
                  />
                </label>
                <label className="text-xs text-slate-600">
                  Ancho (cm)
                  <input
                    type="text"
                    inputMode="decimal"
                    value={truckInputs.width}
                    onChange={(e) => handleTruckTextChange('width', e.target.value)}
                    className="mt-1 w-full rounded border border-slate-300 px-2 py-1 text-sm"
                  />
                </label>
                <label className="text-xs text-slate-600">
                  Alto (cm)
                  <input
                    type="text"
                    inputMode="decimal"
                    value={truckInputs.height}
                    onChange={(e) => handleTruckTextChange('height', e.target.value)}
                    className="mt-1 w-full rounded border border-slate-300 px-2 py-1 text-sm"
                  />
                </label>
                <label className="text-xs text-slate-600">
                  Peso máx. (kg)
                  <input
                    type="text"
                    inputMode="decimal"
                    value={truckInputs.maxWeight}
                    onChange={(e) => handleTruckTextChange('maxWeight', e.target.value)}
                    className="mt-1 w-full rounded border border-slate-300 px-2 py-1 text-sm"
                  />
                </label>
              </div>
            </section>
          </aside>

          <section className="space-y-4 lg:col-span-6">
            <div className="grid grid-cols-3 gap-3">
              <div className="rounded-lg border border-slate-200 bg-white p-3">
                <p className="text-xs text-slate-500">Ocupación volumen</p>
                <p className="text-lg font-semibold">{usedVolumePct}%</p>
              </div>
              <div className="rounded-lg border border-slate-200 bg-white p-3">
                <p className="text-xs text-slate-500">Peso (en camión / total)</p>
                <p className={`text-lg font-semibold ${overWeight ? 'text-red-600' : ''}`}>
                  {placedWeight.toLocaleString('es-AR')} / {totalWeight.toLocaleString('es-AR')} kg
                </p>
              </div>
              <div className="rounded-lg border border-slate-200 bg-white p-3">
                <p className="text-xs text-slate-500">Sin ubicar</p>
                <p className={`text-lg font-semibold ${unplacedCount > 0 ? 'text-amber-600' : ''}`}>
                  {unplacedCount} bultos
                </p>
              </div>
            </div>

            {spaceNotice && (
              <div className="flex items-center justify-between gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800">
                <div className="flex items-center gap-2">
                  <AlertTriangle className="h-4 w-4 shrink-0" />
                  <span>{spaceNotice}</span>
                </div>
                <button
                  type="button"
                  onClick={() => setSpaceNotice(null)}
                  className="rounded p-0.5 hover:bg-red-100"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            )}

            {selectedUnit && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs">
                <span>
                  Seleccionado: <strong>{selectedUnit.exporter}</strong> ·{' '}
                  <strong>{selectedUnit.code}</strong> ({getPackagingByType(selectedUnit.type).label} ·{' '}
                  {isCylindricalCargoType(selectedUnit.type)
                    ? `Largo ${selectedUnit.length} × Diám. ${selectedUnit.diameter ?? selectedUnit.width} cm`
                    : `${selectedUnit.length}×${selectedUnit.width}×${selectedUnit.height} cm`}{' '}
                  · pos {selectedUnit.x},{selectedUnit.y},{selectedUnit.z})
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={rotateSelectedUnit}
                    className="flex items-center gap-1 rounded border border-slate-300 px-2 py-1 hover:bg-slate-50"
                  >
                    <RotateCw className="h-3.5 w-3.5" /> Rotar 90°
                  </button>
                  {selectedUnit.placed && (
                    <button
                      type="button"
                      onClick={() => unplaceUnit(selectedUnit.uid)}
                      className="flex items-center gap-1 rounded border border-slate-300 px-2 py-1 hover:bg-slate-50"
                    >
                      <Undo2 className="h-3.5 w-3.5" /> Devolver a planilla
                    </button>
                  )}
                </div>
              </div>
            )}

            {overWeight && (
              <div className="flex items-center gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">
                <AlertTriangle className="h-4 w-4 shrink-0" />
                <span>El peso total supera el máximo configurado para la unidad.</span>
              </div>
            )}

            {viewMode === '3d' ? (
              <CargoViewer3D
                key={activeTab.id}
                truck={activeTab.truck}
                vehicleModel={activeTab.vehicleModel}
                units={activeTab.units}
                gridMode={gridMode}
                selectedUid={activeTab.selectedUid}
                onSelectUnit={(uid) => updateActiveTab((t) => ({ ...t, selectedUid: uid }))}
                onDropFromList={handleDropFromList}
                onDragExisting={(uid, x, y, z) => {
                  if (
                    typeof window !== 'undefined' &&
                    (window as unknown as { __rightClickDragging?: boolean }).__rightClickDragging
                  ) {
                    return;
                  }
                  handleDragExisting(uid, x, y, z);
                }}
              />
            ) : (
              <CargoViewer2D
                key={activeTab.id}
                truck={activeTab.truck}
                units={activeTab.units}
                gridMode={gridMode}
                selectedUid={activeTab.selectedUid}
                onSelectUnit={(uid) => updateActiveTab((t) => ({ ...t, selectedUid: uid }))}
                onDropFromList={handleDropFromList}
                onDragExisting={(uid, x, y, z) => {
                  if (
                    typeof window !== 'undefined' &&
                    (window as unknown as { __rightClickDragging?: boolean }).__rightClickDragging
                  ) {
                    return;
                  }
                  handleDragExisting(uid, x, y, z);
                }}
              />
            )}
          </section>

          <aside className="rounded-lg border border-slate-200 bg-white p-4 lg:col-span-3">
            <div className="mb-3 flex items-center justify-between">
              <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                Planilla · {activeTab.title}
              </h2>
              <span className="text-xs text-slate-400">{activeTab.units.length} bultos</span>
            </div>

            {otherTabs.length > 0 && (
              <div className="mb-3 rounded border border-blue-200 bg-blue-50/60 p-2 text-[11px]">
                <p className="mb-1 font-medium text-blue-900">Traer bultos desde otra solapa:</p>
                <div className="flex items-center gap-1.5">
                  <select
                    value={pullSourceTabId || otherTabs[0].id}
                    onChange={(e) => setPullSourceTabId(e.target.value)}
                    className="min-w-0 flex-1 rounded border border-slate-300 bg-white px-1.5 py-1 text-[11px]"
                  >
                    {otherTabs.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.title} ({t.units.filter((u) => !u.placed).length} pend.)
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    onClick={() => pullUnitsFromOtherTab(pullSourceTabId || otherTabs[0].id, true)}
                    className="rounded bg-blue-600 px-2 py-1 font-medium text-white hover:bg-blue-700"
                  >
                    Traer
                  </button>
                </div>
              </div>
            )}

            <div className="max-h-[640px] space-y-2.5 overflow-y-auto pr-1">
              {groupedByExporter.map(([exporterName, group]) => {
                const isOpen = !!expandedExporters[exporterName];
                const placedInGroup = group.items.filter((i) => i.placed).length;
                const pendingCount = group.items.length - placedInGroup;
                const chosenBulkTab = bulkTargetTabByExporter[exporterName] || otherTabs[0]?.id || '';

                return (
                  <div
                    key={exporterName}
                    className="rounded border border-slate-200 bg-slate-50/70"
                  >
                    <div className="flex items-center gap-1.5 px-2.5 py-2">
                      <button
                        type="button"
                        onClick={() => toggleExporterAccordion(exporterName)}
                        className="flex min-w-0 flex-1 items-center gap-2 text-left transition hover:opacity-80"
                      >
                        {isOpen ? (
                          <ChevronDown className="h-3.5 w-3.5 shrink-0 text-slate-500" />
                        ) : (
                          <ChevronRight className="h-3.5 w-3.5 shrink-0 text-slate-500" />
                        )}
                        <span
                          className="h-3 w-3 shrink-0 rounded-sm"
                          style={{ backgroundColor: group.color }}
                        />
                        <span className="truncate text-xs font-semibold text-slate-800">
                          {exporterName}
                        </span>
                        <span className="ml-auto shrink-0 text-[11px] text-slate-500">
                          {placedInGroup}/{group.items.length}
                        </span>
                      </button>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-1.5 border-t border-slate-200/80 bg-white/70 px-2.5 py-1.5 text-[10px]">
                      <div className="flex items-center gap-1">
                        {pendingCount > 0 && (
                          <button
                            type="button"
                            onClick={() => placeExporterInCurrentTruck(exporterName)}
                            className="rounded bg-slate-900 px-2 py-0.5 font-medium text-white hover:bg-slate-800"
                          >
                            Subir todo ({pendingCount})
                          </button>
                        )}
                        {placedInGroup > 0 && (
                          <button
                            type="button"
                            onClick={() => unplaceExporterFromCurrentTruck(exporterName)}
                            className="rounded border border-amber-300 bg-amber-50 px-2 py-0.5 font-medium text-amber-900 hover:bg-amber-100"
                          >
                            Bajar ({placedInGroup})
                          </button>
                        )}
                      </div>

                      {otherTabs.length > 0 && (
                        <div className="flex items-center gap-1">
                          <select
                            value={chosenBulkTab}
                            onChange={(e) =>
                              setBulkTargetTabByExporter((prev) => ({
                                ...prev,
                                [exporterName]: e.target.value,
                              }))
                            }
                            className="rounded border border-slate-300 bg-white px-1 py-0.5 text-[10px]"
                          >
                            {otherTabs.map((t) => (
                              <option key={t.id} value={t.id}>
                                {t.title}
                              </option>
                            ))}
                          </select>
                          <button
                            type="button"
                            onClick={() => moveExporterToTab(exporterName, chosenBulkTab)}
                            className="flex items-center gap-0.5 rounded border border-slate-300 bg-white px-1.5 py-0.5 font-medium text-slate-700 hover:bg-slate-100"
                          >
                            <ArrowRightLeft className="h-2.5 w-2.5" /> Pasar grupo
                          </button>
                        </div>
                      )}
                    </div>

                    {isOpen && (
                      <div className="space-y-1.5 border-t border-slate-200 p-2">
                        {group.items.map((unit) => {
                          const isSelected = unit.uid === activeTab.selectedUid;
                          const isCyl = isCylindricalCargoType(unit.type);
                          return (
                            <div
                              key={unit.uid}
                              draggable
                              onDragStart={(e) => {
                                if (e.button === 2) {
                                  e.preventDefault();
                                  return;
                                }
                                e.dataTransfer.setData('text/unit-uid', unit.uid);
                                e.dataTransfer.effectAllowed = 'move';
                                updateActiveTab((t) => ({ ...t, selectedUid: unit.uid }));
                              }}
                              onClick={() =>
                                updateActiveTab((t) => ({ ...t, selectedUid: unit.uid }))
                              }
                              className={`flex cursor-grab items-center justify-between rounded border px-2.5 py-1.5 text-xs transition active:cursor-grabbing ${
                                isSelected
                                  ? 'border-amber-400 bg-amber-50/70'
                                  : 'border-slate-200 bg-white hover:border-slate-300'
                              }`}
                            >
                              <div className="min-w-0">
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <span className="font-semibold text-slate-800">{unit.code}</span>
                                  <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium text-slate-700">
                                    {getPackagingByType(unit.type).label}
                                  </span>
                                  <span
                                    className={`rounded px-1.5 py-0.5 text-[10px] font-medium ${
                                      unit.placed
                                        ? 'bg-emerald-100 text-emerald-800'
                                        : 'bg-slate-100 text-slate-600'
                                    }`}
                                  >
                                    {unit.placed ? 'En furgón' : 'Pendiente'}
                                  </span>
                                </div>
                                <p className="truncate text-[11px] text-slate-500">
                                  {isCyl
                                    ? `L ${unit.length} × Ø ${unit.diameter ?? unit.width} cm`
                                    : `${unit.length}×${unit.width}×${unit.height} cm`}{' '}
                                  · {String(unit.weight).replace('.', ',')} kg
                                </p>
                              </div>

                              <div className="ml-2 flex items-center gap-1">
                                {otherTabs.length > 0 && (
                                  <select
                                    value=""
                                    title="Mover bulto a otra solapa"
                                    onClick={(e) => e.stopPropagation()}
                                    onChange={(e) => {
                                      if (e.target.value) {
                                        moveUnitToTab(unit.uid, e.target.value);
                                        e.target.value = '';
                                      }
                                    }}
                                    className="rounded border border-slate-200 bg-slate-50 px-1 py-0.5 text-[10px] font-medium text-slate-700 hover:bg-slate-100"
                                  >
                                    <option value="">⇄ Pasar a...</option>
                                    {otherTabs.map((t) => (
                                      <option key={t.id} value={t.id}>
                                        {t.title}
                                      </option>
                                    ))}
                                  </select>
                                )}
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    toggleUnitStackable(unit.uid);
                                  }}
                                  className={`rounded border px-1.5 py-0.5 text-[10px] font-medium transition ${
                                    unit.stackable
                                      ? 'border-sky-300 bg-sky-50 text-sky-800'
                                      : 'border-slate-200 bg-slate-50 text-slate-500'
                                  }`}
                                >
                                  {unit.stackable ? 'Apilable' : 'No apilable'}
                                </button>
                                {!unit.placed && (
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      quickPlaceUnit(unit.uid);
                                    }}
                                    className="rounded bg-slate-900 px-2 py-1 text-[10px] font-medium text-white hover:bg-slate-800"
                                  >
                                    Subir
                                  </button>
                                )}
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    removeUnit(unit.uid);
                                  }}
                                  className="p-1 text-slate-400 hover:text-red-600"
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </button>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </aside>
        </div>

        {isSheetOpen && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4">
            <div className="flex max-h-[88vh] w-full max-w-6xl flex-col rounded-xl border border-slate-200 bg-white shadow-xl">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-5 py-3.5">
                <div>
                  <h2 className="text-sm font-semibold text-slate-900">
                    Planilla de consolidado · {activeTab.title}
                  </h2>
                  <p className="text-xs text-slate-500">
                    Podés dejar celdas vacías, conservar el 0 y usar coma (,) para decimales. Cilíndricos usan Largo × Diámetro.
                  </p>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={exportSheetAsXlsx}
                    className="flex items-center gap-1.5 rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                  >
                    <Download className="h-3.5 w-3.5" /> Descargar .xlsx
                  </button>
                  <button
                    type="button"
                    onClick={() => setIsSheetOpen(false)}
                    className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-3 gap-3 border-b border-slate-100 bg-slate-50 px-5 py-2.5 text-xs">
                <div>
                  <span className="text-slate-500">Total bultos: </span>
                  <strong className="text-slate-900">{sheetSummary.totalUnits}</strong>
                </div>
                <div>
                  <span className="text-slate-500">Volumen total: </span>
                  <strong className="text-slate-900">
                    {String(sheetSummary.totalM3).replace('.', ',')} m³
                  </strong>
                </div>
                <div>
                  <span className="text-slate-500">Peso total: </span>
                  <strong className="text-slate-900">
                    {sheetSummary.totalKg.toLocaleString('es-AR')} kg
                  </strong>
                </div>
              </div>

              {otherTabs.length > 0 && (
                <div className="flex flex-wrap items-center gap-2 border-b border-slate-100 bg-blue-50/50 px-5 py-2 text-xs">
                  <span className="font-medium text-slate-700">Traer bultos desde otro camión:</span>
                  <select
                    value={pullSourceTabId || otherTabs[0].id}
                    onChange={(e) => setPullSourceTabId(e.target.value)}
                    className="rounded border border-slate-300 bg-white px-2 py-1 text-xs"
                  >
                    {otherTabs.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.title} ({t.units.filter((u) => !u.placed).length} pendientes /{' '}
                        {t.units.length} total)
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    onClick={() => pullUnitsFromOtherTab(pullSourceTabId || otherTabs[0].id, true)}
                    className="rounded bg-blue-600 px-2.5 py-1 font-medium text-white hover:bg-blue-700"
                  >
                    Traer pendientes
                  </button>
                  <button
                    type="button"
                    onClick={() => pullUnitsFromOtherTab(pullSourceTabId || otherTabs[0].id, false)}
                    className="rounded border border-blue-600 bg-white px-2.5 py-1 font-medium text-blue-700 hover:bg-blue-50"
                  >
                    Traer todos
                  </button>
                </div>
              )}

              <div className="flex-1 overflow-auto p-5">
                <table className="w-full border-collapse text-left text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                      <th className="px-2.5 py-2">Exportador</th>
                      <th className="px-2 py-2">Embalaje (Aduana)</th>
                      <th className="w-20 px-2 py-2">Cant.</th>
                      <th className="w-24 px-2 py-2">Largo (cm)</th>
                      <th className="w-44 px-2 py-2">Medidas (cm)</th>
                      <th className="w-20 px-2 py-2">m³</th>
                      <th className="w-28 px-2 py-2">Peso u. (kg)</th>
                      <th className="w-24 px-2 py-2">Apilable</th>
                      <th className="w-10 px-2 py-2"></th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {groupedSheetRows.map(([exporterName, rows]) => {
                      const isOpen = !!expandedSheetExporters[exporterName];
                      const groupUnits = rows.reduce((acc, r) => {
                        const q = parseDecimalInput(r.quantityText);
                        return acc + (!Number.isNaN(q) && q > 0 ? Math.floor(q) : 0);
                      }, 0);
                      const groupM3 = rows.reduce((acc, r) => acc + computeRowVolumeM3(r), 0);
                      const groupKg = rows.reduce((acc, r) => {
                        const q = parseDecimalInput(r.quantityText);
                        const w = parseDecimalInput(r.weightText);
                        return (
                          acc +
                          (!Number.isNaN(q) && q > 0 && !Number.isNaN(w) && w > 0 ? q * w : 0)
                        );
                      }, 0);

                      return (
                        <React.Fragment key={exporterName}>
                          <tr
                            onClick={() => toggleSheetExporter(exporterName)}
                            className="cursor-pointer bg-slate-100/80 hover:bg-slate-200/60"
                          >
                            <td colSpan={9} className="px-2.5 py-2">
                              <div className="flex items-center justify-between gap-2 text-xs">
                                <div className="flex items-center gap-2 font-semibold text-slate-800">
                                  {isOpen ? (
                                    <ChevronDown className="h-3.5 w-3.5 text-slate-500" />
                                  ) : (
                                    <ChevronRight className="h-3.5 w-3.5 text-slate-500" />
                                  )}
                                  <span>{exporterName}</span>
                                </div>
                                <div className="flex items-center gap-3 text-[11px] text-slate-600">
                                  <span>
                                    <strong>{groupUnits}</strong> bultos
                                  </span>
                                  <span>
                                    <strong>{groupM3.toFixed(3).replace('.', ',')}</strong> m³
                                  </span>
                                  <span>
                                    <strong>{groupKg.toLocaleString('es-AR')}</strong> kg
                                  </span>
                                </div>
                              </div>
                            </td>
                          </tr>

                          {isOpen &&
                            rows.map((row) => {
                              const cyl = isCylindricalCargoType(row.type);
                              const rowM3 = computeRowVolumeM3(row).toFixed(3).replace('.', ',');

                              return (
                                <tr key={row.id} className="hover:bg-slate-50/70">
                                  <td className="px-2 py-1.5">
                                    <input
                                      type="text"
                                      value={row.exporter}
                                      onChange={(e) =>
                                        updateSheetRow(row.id, { exporter: e.target.value })
                                      }
                                      className="w-full rounded border border-slate-300 px-2 py-1 text-xs uppercase"
                                    />
                                  </td>
                                  <td className="px-2 py-1.5">
                                    <select
                                      value={row.type}
                                      onChange={(e) =>
                                        updateSheetRow(row.id, { type: e.target.value as CargoType })
                                      }
                                      className="w-full rounded border border-slate-300 bg-white px-2 py-1 text-xs"
                                    >
                                      {CUSTOMS_PACKAGING_OPTIONS.map((opt) => (
                                        <option key={opt.code} value={opt.cargoType}>
                                          {opt.label} ({opt.code})
                                        </option>
                                      ))}
                                    </select>
                                  </td>
                                  <td className="px-2 py-1.5">
                                    <input
                                      type="text"
                                      inputMode="decimal"
                                      value={row.quantityText}
                                      onChange={(e) =>
                                        updateSheetRow(row.id, { quantityText: e.target.value })
                                      }
                                      className="w-full rounded border border-slate-300 px-2 py-1 text-xs"
                                    />
                                  </td>
                                  <td className="px-2 py-1.5">
                                    <input
                                      type="text"
                                      inputMode="decimal"
                                      value={row.lengthText}
                                      onChange={(e) =>
                                        updateSheetRow(row.id, { lengthText: e.target.value })
                                      }
                                      className="w-full rounded border border-slate-300 px-2 py-1 text-xs"
                                    />
                                  </td>
                                  <td className="px-2 py-1.5">
                                    {cyl ? (
                                      <div className="flex items-center gap-1">
                                        <span className="text-[11px] font-medium text-slate-500">
                                          Ø
                                        </span>
                                        <input
                                          type="text"
                                          inputMode="decimal"
                                          placeholder="Diámetro"
                                          value={row.diameterText}
                                          onChange={(e) =>
                                            updateSheetRow(row.id, { diameterText: e.target.value })
                                          }
                                          className="w-full rounded border border-slate-300 px-2 py-1 text-xs"
                                        />
                                      </div>
                                    ) : (
                                      <div className="grid grid-cols-2 gap-1">
                                        <input
                                          type="text"
                                          inputMode="decimal"
                                          placeholder="Ancho"
                                          value={row.widthText}
                                          onChange={(e) =>
                                            updateSheetRow(row.id, { widthText: e.target.value })
                                          }
                                          className="w-full rounded border border-slate-300 px-1.5 py-1 text-xs"
                                        />
                                        <input
                                          type="text"
                                          inputMode="decimal"
                                          placeholder="Alto"
                                          value={row.heightText}
                                          onChange={(e) =>
                                            updateSheetRow(row.id, { heightText: e.target.value })
                                          }
                                          className="w-full rounded border border-slate-300 px-1.5 py-1 text-xs"
                                        />
                                      </div>
                                    )}
                                  </td>
                                  <td className="px-2 py-1.5 font-medium text-slate-600">{rowM3}</td>
                                  <td className="px-2 py-1.5">
                                    <input
                                      type="text"
                                      inputMode="decimal"
                                      value={row.weightText}
                                      onChange={(e) =>
                                        updateSheetRow(row.id, { weightText: e.target.value })
                                      }
                                      className="w-full rounded border border-slate-300 px-2 py-1 text-xs"
                                    />
                                  </td>
                                  <td className="px-2 py-1.5">
                                    <button
                                      type="button"
                                      onClick={() =>
                                        updateSheetRow(row.id, { stackable: !row.stackable })
                                      }
                                      className={`w-full rounded border px-2 py-1 text-[11px] font-medium transition ${
                                        row.stackable
                                          ? 'border-sky-300 bg-sky-50 text-sky-800'
                                          : 'border-slate-200 bg-slate-50 text-slate-500'
                                      }`}
                                    >
                                      {row.stackable ? 'Apilable' : 'No apilable'}
                                    </button>
                                  </td>
                                  <td className="px-2 py-1.5 text-center">
                                    <button
                                      type="button"
                                      onClick={() => removeSheetRow(row.id)}
                                      className="p-1 text-slate-400 hover:text-red-600"
                                    >
                                      <Trash2 className="h-3.5 w-3.5" />
                                    </button>
                                  </td>
                                </tr>
                              );
                            })}
                        </React.Fragment>
                      );
                    })}
                  </tbody>
                </table>

                <div className="mt-3 flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => addSheetRowForExporter('')}
                    className="flex items-center gap-1 rounded-lg border border-dashed border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-700 hover:border-slate-400 hover:bg-slate-50"
                  >
                    <Plus className="h-3.5 w-3.5" /> Agregar fila
                  </button>
                  {sheetRows[sheetRows.length - 1]?.exporter && (
                    <button
                      type="button"
                      onClick={() =>
                        addSheetRowForExporter(sheetRows[sheetRows.length - 1].exporter)
                      }
                      className="flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100"
                    >
                      <Plus className="h-3.5 w-3.5" /> Otra fila para{' '}
                      {sheetRows[sheetRows.length - 1].exporter}
                    </button>
                  )}
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-end gap-2 border-t border-slate-200 px-5 py-3">
                <button
                  type="button"
                  onClick={() => setIsSheetOpen(false)}
                  className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                >
                  Cancelar
                </button>
                <button
                  type="button"
                  onClick={() => applySheetToTruck(false)}
                  className="flex items-center gap-1.5 rounded-lg border border-slate-900 bg-white px-3 py-1.5 text-xs font-medium text-slate-900 hover:bg-slate-50"
                >
                  <Plus className="h-3.5 w-3.5" /> Agregar a {activeTab.title}
                </button>
                <button
                  type="button"
                  onClick={() => applySheetToTruck(true)}
                  className="flex items-center gap-1.5 rounded-lg bg-slate-900 px-3.5 py-1.5 text-xs font-medium text-white hover:bg-slate-800"
                >
                  <Check className="h-3.5 w-3.5" /> Reemplazar carga de {activeTab.title}
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </main>
  );
}