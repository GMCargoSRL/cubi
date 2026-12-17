export type CargoType =
  | 'esqueleto'
  | 'frasco'
  | 'paleta'
  | 'cuniete'
  | 'contenedor'
  | 'caja'
  | 'cajon'
  | 'fardo'
  | 'bolsa'
  | 'lata'
  | 'tambor'
  | 'bidon'
  | 'paquete'
  | 'atado'
  | 'a_granel'
  | 'pieza'
  | 'rollo'
  | 'rollizo'
  | 'bloque'
  | 'bultos';

export interface CustomsPackagingOption {
  code: number;
  label: string;
  cargoType: CargoType;
  cylindrical?: boolean;
}

export const CUSTOMS_PACKAGING_OPTIONS: CustomsPackagingOption[] = [
  { code: 1, label: 'ESQUELETO', cargoType: 'esqueleto' },
  { code: 2, label: 'FRASCO', cargoType: 'frasco', cylindrical: true },
  { code: 3, label: 'PALETA', cargoType: 'paleta' },
  { code: 4, label: 'CUNIETE', cargoType: 'cuniete' },
  { code: 5, label: 'CONTNEDOR', cargoType: 'contenedor' },
  { code: 6, label: 'CAJA', cargoType: 'caja' },
  { code: 7, label: 'CAJON', cargoType: 'cajon' },
  { code: 8, label: 'FARDO', cargoType: 'fardo', cylindrical: true },
  { code: 9, label: 'BOLSA', cargoType: 'bolsa' },
  { code: 10, label: 'LATA', cargoType: 'lata' },
  { code: 11, label: 'TAMBOR', cargoType: 'tambor', cylindrical: true },
  { code: 12, label: 'BIDON', cargoType: 'bidon' },
  { code: 13, label: 'PAQUETE', cargoType: 'paquete' },
  { code: 30, label: 'ATADO', cargoType: 'atado' },
  { code: 31, label: 'ROLLO', cargoType: 'rollo', cylindrical: true },
  { code: 32, label: 'A GRANEL', cargoType: 'a_granel' },
  { code: 33, label: 'PIEZA', cargoType: 'pieza' },
  { code: 34, label: 'ROLLIZO', cargoType: 'rollizo', cylindrical: true },
  { code: 35, label: 'BLOQUE', cargoType: 'bloque' },
  { code: 99, label: 'BULTOS', cargoType: 'bultos' },
];

export const CYLINDRICAL_CARGO_TYPES = new Set<CargoType>([
  'frasco',
  'fardo',
  'tambor',
  'rollo',
  'rollizo',
]);

export function isCylindricalCargoType(type: CargoType): boolean {
  return CYLINDRICAL_CARGO_TYPES.has(type);
}

export function getPackagingByType(type: CargoType): CustomsPackagingOption {
  return (
    CUSTOMS_PACKAGING_OPTIONS.find((item) => item.cargoType === type) ||
    CUSTOMS_PACKAGING_OPTIONS.find((item) => item.cargoType === 'paleta')!
  );
}

export type VehicleModel = 'furgon' | 'carreta' | 'ford915';

export type GridMode = 'grid' | 'free';

export interface TruckDimensions {
  length: number;
  width: number;
  height: number;
  maxWeight: number;
}

export interface CargoUnit {
  uid: string;
  exporter: string;
  code: string;
  type: CargoType;
  packagingCode?: number;
  length: number;
  width: number;
  height: number;
  diameter?: number;
  weight: number;
  stackable: boolean;
  color: string;
  placed: boolean;
  x: number;
  y: number;
  z: number;
}

export interface CargoItem {
  id: string;
  label: string;
  quantity: number;
  exporter?: string;
  code?: string;
  type?: CargoType;
  packagingCode?: number;
  length: number;
  width: number;
  height: number;
  diameter?: number;
  weight: number;
  stackable?: boolean;
  color?: string;
}

export interface PlacedItem {
  id?: string;
  itemId: string;
  uid?: string;
  label?: string;
  quantity?: number;
  exporter?: string;
  code?: string;
  type?: CargoType;
  packagingCode?: number;
  length: number;
  width: number;
  height: number;
  diameter?: number;
  weight: number;
  stackable?: boolean;
  color?: string;
  placed?: boolean;
  x: number;
  y: number;
  z: number;
  rotL?: number;
  rotW?: number;
  rotH?: number;
}

export interface PackResult {
  placed: PlacedItem[];
  unplaced?: CargoItem[];
  unplacedCount: number;
  usedVolume?: number;
  usedVolumePct?: number;
  totalVolume?: number;
  usedWeight?: number;
  totalWeight?: number;
  overWeight?: boolean;
  maxWeight?: number;
}

export interface TruckTab {
  id: string;
  title: string;
  vehicleModel: VehicleModel;
  truck: TruckDimensions;
  units: CargoUnit[];
  selectedUid: string | null;
}

export const STANDARD_PALLET_GRID = {
  stepWidth: 120,
  stepLength: 100,
  stepHeight: 130,
};

export const VEHICLE_PRESETS: Record<
  VehicleModel,
  { name: string; dimensions: TruckDimensions }
> = {
  furgon: {
    name: 'Furgón / Sider',
    dimensions: {
      length: 1450,
      width: 250,
      height: 270,
      maxWeight: 25000,
    },
  },
  carreta: {
    name: 'Carreta',
    dimensions: {
      length: 1450,
      width: 250,
      height: 270,
      maxWeight: 28000,
    },
  },
  ford915: {
    name: 'Ford 915',
    dimensions: {
      length: 550,
      width: 240,
      height: 260,
      maxWeight: 2300,
    },
  },
};