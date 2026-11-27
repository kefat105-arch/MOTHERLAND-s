export type HospitalPropKind =
  | 'hospital_bed'
  | 'wheelchair'
  | 'iv_stand'
  | 'medicine_cabinet'
  | 'ecg_monitor'
  | 'oxygen_tank'
  | 'surgery_table'
  | 'office_chair'
  | 'reception_desk'
  | 'waiting_bench'
  | 'stretcher'
  | 'biohazard_bin'
  | 'privacy_screen'
  | 'xray_lightbox'
  | 'morgue_fridge'
  | 'autopsy_table'
  | 'defibrillator_cart'
  | 'supply_crate'
  | 'laundry_cart'
  | 'vending_machine'
  | 'water_cooler'
  | 'filing_cabinet'
  | 'patient_locker'
  | 'nightstand'
  | 'washbasin'
  | 'biohazard_barrel'
  | 'fire_extinguisher'
  | 'mop_bucket'
  | 'skeleton_stand'
  | 'dead_plant';

export interface HospitalPropCatalogItem {
  kind: HospitalPropKind;
  label: string;
  bnLabel: string;
  collisionRadius: number;
  height: number;
  largeProp?: boolean;
}

// Life-sized ~1.82x Roblox scale (matching ~3.1u tall Roblox avatar = 1.70m)
export const HOSPITAL_PROP_CATALOG: HospitalPropCatalogItem[] = [
  { kind: 'hospital_bed', label: 'Hospital Bed', bnLabel: 'হাসপাতাল বেড', collisionRadius: 1.9, height: 2.2, largeProp: true },
  { kind: 'wheelchair', label: 'Wheelchair', bnLabel: 'হুইলচেয়ার', collisionRadius: 1.0, height: 1.95 },
  { kind: 'iv_stand', label: 'IV Drip Stand', bnLabel: 'স্যালাইন স্ট্যান্ড', collisionRadius: 0.65, height: 3.7 },
  { kind: 'medicine_cabinet', label: 'Showcase Cabinet', bnLabel: 'মেডিসিন শোকেস', collisionRadius: 1.45, height: 4.05, largeProp: true },
  { kind: 'ecg_monitor', label: 'ECG Monitor', bnLabel: 'ইসিজি মনিটর', collisionRadius: 0.85, height: 2.75 },
  { kind: 'oxygen_tank', label: 'Oxygen Tank', bnLabel: 'অক্সিজেন সিলিন্ডার', collisionRadius: 0.65, height: 2.75 },
  { kind: 'surgery_table', label: 'Surgery Table', bnLabel: 'অপারেশন টেবিল', collisionRadius: 1.75, height: 1.95, largeProp: true },
  { kind: 'office_chair', label: 'Doctor Chair', bnLabel: 'চেয়ার', collisionRadius: 0.78, height: 1.95 },
  { kind: 'reception_desk', label: 'Medical Desk', bnLabel: 'টেবিল / ডেস্ক', collisionRadius: 1.9, height: 2.1, largeProp: true },
  { kind: 'waiting_bench', label: 'Waiting Bench', bnLabel: 'বেঞ্চ', collisionRadius: 1.65, height: 1.7, largeProp: true },
  { kind: 'stretcher', label: 'ER Stretcher', bnLabel: 'স্ট্রেচার', collisionRadius: 1.65, height: 1.75, largeProp: true },
  { kind: 'biohazard_bin', label: 'Biohazard Bin', bnLabel: 'বায়োহ্যাজার্ড বিন', collisionRadius: 0.68, height: 1.78 },
  { kind: 'privacy_screen', label: 'Privacy Screen', bnLabel: 'পর্দা ডিভাইডার', collisionRadius: 1.55, height: 3.45, largeProp: true },
  { kind: 'xray_lightbox', label: 'X-Ray Viewer', bnLabel: 'এক্স-রে বোর্ড', collisionRadius: 0.95, height: 3.5, largeProp: true },
  { kind: 'morgue_fridge', label: 'Morgue Fridge', bnLabel: 'মর্গ ফ্রিজ', collisionRadius: 1.55, height: 4.0, largeProp: true },
  { kind: 'autopsy_table', label: 'Autopsy Table', bnLabel: 'অটোপসি টেবিল', collisionRadius: 1.7, height: 1.85, largeProp: true },
  { kind: 'defibrillator_cart', label: 'Crash Cart', bnLabel: 'ক্র্যাশ কার্ট', collisionRadius: 0.95, height: 2.35 },
  { kind: 'supply_crate', label: 'Supply Crates', bnLabel: 'সাপ্লাই বক্স', collisionRadius: 0.85, height: 1.75 },
  { kind: 'laundry_cart', label: 'Laundry Cart', bnLabel: 'লন্ড্রি ট্রলি', collisionRadius: 0.95, height: 2.15 },
  { kind: 'vending_machine', label: 'Vending Machine', bnLabel: 'ভেন্ডিং মেশিন', collisionRadius: 1.25, height: 3.95, largeProp: true },
  { kind: 'water_cooler', label: 'Water Cooler', bnLabel: 'ওয়াটার কুলার', collisionRadius: 0.65, height: 2.6 },
  { kind: 'filing_cabinet', label: 'Filing Cabinet', bnLabel: 'ফাইল ক্যাবিনেট', collisionRadius: 0.8, height: 2.95 },
  { kind: 'patient_locker', label: 'Ward Locker', bnLabel: 'লকার', collisionRadius: 1.05, height: 3.8, largeProp: true },
  { kind: 'nightstand', label: 'Nightstand', bnLabel: 'বেডসাইড টেবিল', collisionRadius: 0.72, height: 1.75 },
  { kind: 'washbasin', label: 'Scrub Sink', bnLabel: 'হাত ধোয়া বেসিন', collisionRadius: 0.85, height: 2.55 },
  { kind: 'biohazard_barrel', label: 'Hazard Drum', bnLabel: 'হ্যাজার্ড ড্রাম', collisionRadius: 0.75, height: 2.15 },
  { kind: 'fire_extinguisher', label: 'Extinguisher', bnLabel: 'ফায়ার এক্সটিংগুইশার', collisionRadius: 0.55, height: 1.75 },
  { kind: 'mop_bucket', label: 'Mop Bucket', bnLabel: 'মপ বালতি', collisionRadius: 0.65, height: 2.4 },
  { kind: 'skeleton_stand', label: 'Anatomy Skeleton', bnLabel: 'কঙ্কাল মডেল', collisionRadius: 0.68, height: 3.28 },
  { kind: 'dead_plant', label: 'Withered Plant', bnLabel: 'শুকনো গাছের টব', collisionRadius: 0.72, height: 2.5 },
];

export const HOSPITAL_MAX_PLAYERS = 8;
export const HOSPITAL_HIDE_SECONDS = 30;
export const HOSPITAL_SEEK_SECONDS = 180;
export const HOSPITAL_STARTING_SECONDS = 3;
export const HOSPITAL_ENDED_SECONDS = 7;

export const HOSPITAL_MAX_HIDER_LIVES = 3;
export const HOSPITAL_SCAN_COOLDOWN_MS = 30000;
export const HOSPITAL_PUNCH_COOLDOWN_MS = 950;
export const HOSPITAL_PANIC_BURST_MS = 3000;

export const HOSPITAL_BOUNDS = {
  minX: -38.0,
  maxX: 38.0,
  minZ: -32.0,
  maxZ: 32.0,
  floorHeights: [0, 7.2, 14.4] as const,
  floorThickness: 0.4,
  ceilingHeight: 6.8,
};

// Large 8-Player Intake & Seeker Holding Hall on Floor 1 South Center (31m x 15m)
export const HOLDING_ROOM_BOUNDS = {
  minX: -15.5,
  maxX: 15.5,
  minZ: 17.0,
  maxZ: 31.8,
  doorZ: 16.8,
  doorHalfWidth: 4.2,
};

export interface HospitalStairwellDef {
  id: 'stair_1_to_2' | 'stair_2_to_3';
  fromFloor: number;
  toFloor: number;
  minX: number;
  maxX: number;
  zStart: number;
  zEnd: number;
  yStart: number;
  yEnd: number;
}

export const HOSPITAL_STAIRWELLS: HospitalStairwellDef[] = [
  {
    id: 'stair_1_to_2',
    fromFloor: 0,
    toFloor: 1,
    minX: -13.0,
    maxX: -6.8,
    zStart: -28.0,
    zEnd: -12.0,
    yStart: 0,
    yEnd: 7.2,
  },
  {
    id: 'stair_2_to_3',
    fromFloor: 1,
    toFloor: 2,
    minX: 6.8,
    maxX: 13.0,
    zStart: -28.0,
    zEnd: -12.0,
    yStart: 7.2,
    yEnd: 14.4,
  },
];

export interface PlacedHospitalProp {
  id: string;
  kind: HospitalPropKind;
  floor: 0 | 1 | 2;
  x: number;
  z: number;
  rotY: number;
  roomLabel: string;
}

export const HOSPITAL_STATIC_PROPS: PlacedHospitalProp[] = [
  // ================= FLOOR 1 (y = 0): INTAKE HALL, LOBBY, CORRIDOR, ER, PHARMACY & MORGUE =================
  // Intake / Holding Hall
  { id: 'f1_hold_bench_w1', kind: 'waiting_bench', floor: 0, x: -12.5, z: 24.5, rotY: Math.PI / 2, roomLabel: 'Intake Hall' },
  { id: 'f1_hold_bench_e1', kind: 'waiting_bench', floor: 0, x: 12.5, z: 24.5, rotY: -Math.PI / 2, roomLabel: 'Intake Hall' },
  { id: 'f1_hold_vend', kind: 'vending_machine', floor: 0, x: -13.6, z: 29.8, rotY: Math.PI / 2, roomLabel: 'Intake Hall' },
  { id: 'f1_hold_cool', kind: 'water_cooler', floor: 0, x: -10.8, z: 30.2, rotY: Math.PI, roomLabel: 'Intake Hall' },
  { id: 'f1_hold_desk', kind: 'reception_desk', floor: 0, x: 9.8, z: 29.2, rotY: Math.PI, roomLabel: 'Intake Hall' },
  { id: 'f1_hold_chair', kind: 'office_chair', floor: 0, x: 9.8, z: 26.8, rotY: 0, roomLabel: 'Intake Hall' },
  { id: 'f1_hold_bin_w', kind: 'biohazard_bin', floor: 0, x: -13.8, z: 18.6, rotY: 0, roomLabel: 'Intake Hall' },
  { id: 'f1_hold_ext_e', kind: 'fire_extinguisher', floor: 0, x: 14.2, z: 18.4, rotY: 0, roomLabel: 'Intake Hall' },
  { id: 'f1_hold_wc', kind: 'wheelchair', floor: 0, x: -6.5, z: 29.0, rotY: 0.4, roomLabel: 'Intake Hall' },
  { id: 'f1_hold_crate', kind: 'supply_crate', floor: 0, x: 13.8, z: 29.8, rotY: 0.2, roomLabel: 'Intake Hall' },
  { id: 'f1_hold_plant', kind: 'dead_plant', floor: 0, x: -6.2, z: 18.6, rotY: 0, roomLabel: 'Intake Hall' },
  { id: 'f1_hold_locker', kind: 'patient_locker', floor: 0, x: 3.5, z: 30.4, rotY: Math.PI, roomLabel: 'Intake Hall' },

  // Floor 1 Main Reception Lobby & North Corridor
  { id: 'f1_desk_rec', kind: 'reception_desk', floor: 0, x: 0, z: 7.2, rotY: 0, roomLabel: 'Reception Lobby' },
  { id: 'f1_chair_rec1', kind: 'office_chair', floor: 0, x: -1.8, z: 4.8, rotY: 0.3, roomLabel: 'Reception Lobby' },
  { id: 'f1_chair_rec2', kind: 'office_chair', floor: 0, x: 1.8, z: 4.8, rotY: -0.3, roomLabel: 'Reception Lobby' },
  { id: 'f1_file_rec1', kind: 'filing_cabinet', floor: 0, x: -5.2, z: 7.2, rotY: Math.PI / 2, roomLabel: 'Reception Lobby' },
  { id: 'f1_cool_rec', kind: 'water_cooler', floor: 0, x: 5.5, z: 7.2, rotY: -Math.PI / 2, roomLabel: 'Reception Lobby' },
  { id: 'f1_bench_w1', kind: 'waiting_bench', floor: 0, x: -13.2, z: 12.2, rotY: Math.PI / 2, roomLabel: 'Waiting Hall' },
  { id: 'f1_bench_w2', kind: 'waiting_bench', floor: 0, x: -13.2, z: 4.5, rotY: Math.PI / 2, roomLabel: 'Waiting Hall' },
  { id: 'f1_bench_e1', kind: 'waiting_bench', floor: 0, x: 13.2, z: 12.2, rotY: -Math.PI / 2, roomLabel: 'Waiting Hall' },
  { id: 'f1_bench_e2', kind: 'waiting_bench', floor: 0, x: 13.2, z: 4.5, rotY: -Math.PI / 2, roomLabel: 'Waiting Hall' },
  { id: 'f1_vend_lob', kind: 'vending_machine', floor: 0, x: 16.0, z: 13.5, rotY: -Math.PI / 2, roomLabel: 'Waiting Hall' },
  { id: 'f1_plant_lob1', kind: 'dead_plant', floor: 0, x: -16.2, z: 14.2, rotY: 0, roomLabel: 'Waiting Hall' },
  { id: 'f1_plant_lob2', kind: 'dead_plant', floor: 0, x: 16.2, z: 1.5, rotY: 0, roomLabel: 'Waiting Hall' },
  { id: 'f1_wc_lob1', kind: 'wheelchair', floor: 0, x: -8.0, z: -1.5, rotY: 0.9, roomLabel: 'Main Corridor' },
  { id: 'f1_wc_lob2', kind: 'wheelchair', floor: 0, x: 8.5, z: -3.0, rotY: -1.4, roomLabel: 'Main Corridor' },
  { id: 'f1_bin_lob1', kind: 'biohazard_bin', floor: 0, x: 16.2, z: -2.0, rotY: 0, roomLabel: 'Main Corridor' },
  { id: 'f1_mop_lob', kind: 'mop_bucket', floor: 0, x: -16.0, z: 0.5, rotY: 0.4, roomLabel: 'Main Corridor' },
  { id: 'f1_cab_lob1', kind: 'medicine_cabinet', floor: 0, x: -16.4, z: -6.0, rotY: Math.PI / 2, roomLabel: 'Corridor Annex' },
  { id: 'f1_cab_lob2', kind: 'medicine_cabinet', floor: 0, x: 16.4, z: -7.5, rotY: -Math.PI / 2, roomLabel: 'Corridor Annex' },
  { id: 'f1_str_cor', kind: 'stretcher', floor: 0, x: -1.5, z: -13.5, rotY: 0.3, roomLabel: 'North Hall' },
  { id: 'f1_iv_cor1', kind: 'iv_stand', floor: 0, x: 4.5, z: -15.5, rotY: 0, roomLabel: 'North Hall' },
  { id: 'f1_crash_cor', kind: 'defibrillator_cart', floor: 0, x: 14.5, z: -20.5, rotY: -Math.PI / 2, roomLabel: 'North Hall' },
  { id: 'f1_ext_cor', kind: 'fire_extinguisher', floor: 0, x: -4.8, z: -25.0, rotY: 0, roomLabel: 'Stair Landing' },
  { id: 'f1_barrel_cor', kind: 'biohazard_barrel', floor: 0, x: 14.8, z: -29.2, rotY: 0, roomLabel: 'North Alcove' },
  { id: 'f1_crate_cor', kind: 'supply_crate', floor: 0, x: 11.2, z: -29.5, rotY: 0.1, roomLabel: 'North Alcove' },
  { id: 'f1_laundry_cor', kind: 'laundry_cart', floor: 0, x: 2.0, z: -28.0, rotY: 0, roomLabel: 'North Alcove' },

  // Floor 1 West Wing: ER Bays & Trauma Unit
  { id: 'f1_bed_er1', kind: 'hospital_bed', floor: 0, x: -33.2, z: 23.0, rotY: Math.PI / 2, roomLabel: 'ER Bay 1' },
  { id: 'f1_ns_er1', kind: 'nightstand', floor: 0, x: -34.6, z: 19.6, rotY: Math.PI / 2, roomLabel: 'ER Bay 1' },
  { id: 'f1_iv_er1', kind: 'iv_stand', floor: 0, x: -30.5, z: 26.2, rotY: 0, roomLabel: 'ER Bay 1' },
  { id: 'f1_scr_er1', kind: 'privacy_screen', floor: 0, x: -29.8, z: 18.2, rotY: 0, roomLabel: 'ER Bay 1' },
  { id: 'f1_ecg_er1', kind: 'ecg_monitor', floor: 0, x: -35.2, z: 27.0, rotY: 0.4, roomLabel: 'ER Bay 1' },
  { id: 'f1_bed_er2', kind: 'hospital_bed', floor: 0, x: -33.2, z: 12.0, rotY: Math.PI / 2, roomLabel: 'ER Bay 2' },
  { id: 'f1_oxy_er2', kind: 'oxygen_tank', floor: 0, x: -35.6, z: 15.5, rotY: 0, roomLabel: 'ER Bay 2' },
  { id: 'f1_chair_er2', kind: 'office_chair', floor: 0, x: -25.0, z: 14.5, rotY: 1.1, roomLabel: 'ER Bay 2' },
  { id: 'f1_sink_er', kind: 'washbasin', floor: 0, x: -20.8, z: 20.5, rotY: Math.PI / 2, roomLabel: 'ER Scrub' },
  { id: 'f1_desk_er', kind: 'reception_desk', floor: 0, x: -23.5, z: 27.5, rotY: Math.PI, roomLabel: 'ER Triage Desk' },
  { id: 'f1_crash_er', kind: 'defibrillator_cart', floor: 0, x: -22.2, z: 14.5, rotY: -0.6, roomLabel: 'ER Triage' },
  { id: 'f1_bed_er3', kind: 'hospital_bed', floor: 0, x: -33.2, z: 1.0, rotY: Math.PI / 2, roomLabel: 'ER Bay 3' },
  { id: 'f1_ns_er3', kind: 'nightstand', floor: 0, x: -34.6, z: -2.2, rotY: Math.PI / 2, roomLabel: 'ER Bay 3' },
  { id: 'f1_str_er1', kind: 'stretcher', floor: 0, x: -23.2, z: 4.5, rotY: 0.15, roomLabel: 'ER Triage' },
  { id: 'f1_wc_er2', kind: 'wheelchair', floor: 0, x: -21.8, z: -5.5, rotY: 2.3, roomLabel: 'ER Triage' },
  { id: 'f1_laundry_er', kind: 'laundry_cart', floor: 0, x: -20.8, z: 12.8, rotY: Math.PI / 2, roomLabel: 'ER Hall' },
  { id: 'f1_bed_er4', kind: 'hospital_bed', floor: 0, x: -33.2, z: -12.0, rotY: Math.PI / 2, roomLabel: 'Trauma Unit' },
  { id: 'f1_surg_er', kind: 'surgery_table', floor: 0, x: -29.5, z: -24.0, rotY: 0, roomLabel: 'Trauma Unit' },
  { id: 'f1_ecg_er2', kind: 'ecg_monitor', floor: 0, x: -25.2, z: -26.5, rotY: -0.5, roomLabel: 'Trauma Unit' },
  { id: 'f1_cab_er', kind: 'medicine_cabinet', floor: 0, x: -36.2, z: -24.0, rotY: Math.PI / 2, roomLabel: 'Trauma Unit' },
  { id: 'f1_bin_er', kind: 'biohazard_bin', floor: 0, x: -21.8, z: -22.0, rotY: 0, roomLabel: 'Trauma Unit' },
  { id: 'f1_barrel_er', kind: 'biohazard_barrel', floor: 0, x: -35.8, z: -29.8, rotY: 0, roomLabel: 'Trauma Unit' },
  { id: 'f1_bench_er', kind: 'waiting_bench', floor: 0, x: -28.0, z: 29.8, rotY: Math.PI, roomLabel: 'ER Waiting' },

  // Floor 1 East Wing: Pharmacy, Storage & Morgue / Autopsy Lab
  { id: 'f1_cab_ph1', kind: 'medicine_cabinet', floor: 0, x: 36.0, z: 23.5, rotY: -Math.PI / 2, roomLabel: 'Pharmacy' },
  { id: 'f1_cab_ph2', kind: 'medicine_cabinet', floor: 0, x: 36.0, z: 16.0, rotY: -Math.PI / 2, roomLabel: 'Pharmacy' },
  { id: 'f1_cab_ph3', kind: 'medicine_cabinet', floor: 0, x: 36.0, z: 8.5, rotY: -Math.PI / 2, roomLabel: 'Pharmacy' },
  { id: 'f1_desk_ph', kind: 'reception_desk', floor: 0, x: 25.0, z: 14.5, rotY: -Math.PI / 2, roomLabel: 'Pharmacy' },
  { id: 'f1_chair_ph', kind: 'office_chair', floor: 0, x: 28.0, z: 14.5, rotY: -Math.PI / 2, roomLabel: 'Pharmacy' },
  { id: 'f1_file_ph', kind: 'filing_cabinet', floor: 0, x: 22.0, z: 29.6, rotY: Math.PI, roomLabel: 'Pharmacy' },
  { id: 'f1_crate_ph1', kind: 'supply_crate', floor: 0, x: 32.5, z: 29.5, rotY: 0.2, roomLabel: 'Pharmacy Store' },
  { id: 'f1_crate_ph2', kind: 'supply_crate', floor: 0, x: 28.0, z: 29.5, rotY: -0.1, roomLabel: 'Pharmacy Store' },
  { id: 'f1_cool_ph', kind: 'water_cooler', floor: 0, x: 20.8, z: 22.0, rotY: Math.PI / 2, roomLabel: 'Pharmacy' },
  { id: 'f1_bin_ph', kind: 'biohazard_bin', floor: 0, x: 21.5, z: 19.0, rotY: 0, roomLabel: 'Pharmacy' },
  { id: 'f1_morg_fr1', kind: 'morgue_fridge', floor: 0, x: 35.8, z: -21.0, rotY: -Math.PI / 2, roomLabel: 'Morgue Vault' },
  { id: 'f1_morg_fr2', kind: 'morgue_fridge', floor: 0, x: 35.8, z: -26.5, rotY: -Math.PI / 2, roomLabel: 'Morgue Vault' },
  { id: 'f1_auto_m1', kind: 'autopsy_table', floor: 0, x: 28.0, z: -18.0, rotY: 0, roomLabel: 'Autopsy Lab' },
  { id: 'f1_auto_m2', kind: 'autopsy_table', floor: 0, x: 28.0, z: -26.0, rotY: 0, roomLabel: 'Autopsy Lab' },
  { id: 'f1_sink_morg', kind: 'washbasin', floor: 0, x: 20.8, z: -23.0, rotY: Math.PI / 2, roomLabel: 'Autopsy Lab' },
  { id: 'f1_str_morg1', kind: 'stretcher', floor: 0, x: 31.5, z: -4.5, rotY: -Math.PI / 2, roomLabel: 'Morgue Prep' },
  { id: 'f1_str_morg2', kind: 'stretcher', floor: 0, x: 31.5, z: -10.5, rotY: -Math.PI / 2, roomLabel: 'Morgue Prep' },
  { id: 'f1_ecg_morg', kind: 'ecg_monitor', floor: 0, x: 22.8, z: -6.0, rotY: 0.5, roomLabel: 'Morgue Prep' },
  { id: 'f1_oxy_morg', kind: 'oxygen_tank', floor: 0, x: 21.2, z: -29.8, rotY: 0, roomLabel: 'Cold Storage' },
  { id: 'f1_barrel_morg', kind: 'biohazard_barrel', floor: 0, x: 23.5, z: -29.8, rotY: 0, roomLabel: 'Cold Storage' },
  { id: 'f1_skel_morg', kind: 'skeleton_stand', floor: 0, x: 21.5, z: -1.5, rotY: -0.6, roomLabel: 'Anatomy Annex' },

  // ================= FLOOR 2 (y = 7.2): OPERATING THEATERS, WARDS, NURSE HUB & LOCKER ROOM =================
  // Floor 2 Central Nurse Hub & Corridors
  { id: 'f2_desk_ns', kind: 'reception_desk', floor: 1, x: 0, z: 12.5, rotY: Math.PI, roomLabel: '2F Nurse Station' },
  { id: 'f2_chair_ns1', kind: 'office_chair', floor: 1, x: -1.5, z: 15.6, rotY: 0.2, roomLabel: '2F Nurse Station' },
  { id: 'f2_chair_ns2', kind: 'office_chair', floor: 1, x: 1.6, z: 15.6, rotY: -0.2, roomLabel: '2F Nurse Station' },
  { id: 'f2_file_ns1', kind: 'filing_cabinet', floor: 1, x: -4.8, z: 12.5, rotY: Math.PI / 2, roomLabel: '2F Nurse Station' },
  { id: 'f2_cool_ns', kind: 'water_cooler', floor: 1, x: 5.0, z: 12.5, rotY: -Math.PI / 2, roomLabel: '2F Nurse Station' },
  { id: 'f2_cab_ns', kind: 'medicine_cabinet', floor: 1, x: 8.5, z: 29.8, rotY: Math.PI, roomLabel: '2F Supply' },
  { id: 'f2_cab_ns2', kind: 'medicine_cabinet', floor: 1, x: -8.5, z: 29.8, rotY: Math.PI, roomLabel: '2F Supply' },
  { id: 'f2_lock_2f1', kind: 'patient_locker', floor: 1, x: 0.0, z: 29.8, rotY: Math.PI, roomLabel: '2F Locker Bay' },
  { id: 'f2_lock_2f2', kind: 'patient_locker', floor: 1, x: 3.4, z: 29.8, rotY: Math.PI, roomLabel: '2F Locker Bay' },
  { id: 'f2_bench_2f1', kind: 'waiting_bench', floor: 1, x: -12.5, z: 22.5, rotY: Math.PI / 2, roomLabel: '2F Alcove' },
  { id: 'f2_bench_2f2', kind: 'waiting_bench', floor: 1, x: 12.5, z: 22.5, rotY: -Math.PI / 2, roomLabel: '2F Alcove' },
  { id: 'f2_vend_2f', kind: 'vending_machine', floor: 1, x: -14.5, z: 28.5, rotY: Math.PI / 2, roomLabel: '2F Lounge' },
  { id: 'f2_plant_2f', kind: 'dead_plant', floor: 1, x: 15.5, z: 28.5, rotY: 0, roomLabel: '2F Lounge' },
  { id: 'f2_wc_2f1', kind: 'wheelchair', floor: 1, x: 3.8, z: 2.0, rotY: -1.1, roomLabel: '2F Corridor' },
  { id: 'f2_wc_2f2', kind: 'wheelchair', floor: 1, x: -4.8, z: -4.0, rotY: 0.6, roomLabel: '2F Corridor' },
  { id: 'f2_str_2f', kind: 'stretcher', floor: 1, x: 0.0, z: -11.5, rotY: Math.PI / 2, roomLabel: '2F North Hall' },
  { id: 'f2_mop_2f', kind: 'mop_bucket', floor: 1, x: 15.8, z: -10.0, rotY: 0.3, roomLabel: '2F Corridor' },
  { id: 'f2_ext_2f', kind: 'fire_extinguisher', floor: 1, x: -4.5, z: -24.5, rotY: 0, roomLabel: '2F Stair Landing' },
  { id: 'f2_crate_2f', kind: 'supply_crate', floor: 1, x: 1.5, z: -27.5, rotY: 0.25, roomLabel: '2F Storage' },

  // Floor 2 West Wing: Operating Rooms A & B + Scrub Bay
  { id: 'f2_surg_or1', kind: 'surgery_table', floor: 1, x: -29.5, z: 14.5, rotY: 0, roomLabel: 'Operating Room A' },
  { id: 'f2_ecg_or1', kind: 'ecg_monitor', floor: 1, x: -25.0, z: 16.5, rotY: -0.8, roomLabel: 'Operating Room A' },
  { id: 'f2_oxy_or1', kind: 'oxygen_tank', floor: 1, x: -35.0, z: 18.8, rotY: 0, roomLabel: 'Operating Room A' },
  { id: 'f2_iv_or1', kind: 'iv_stand', floor: 1, x: -25.5, z: 11.2, rotY: 0, roomLabel: 'Operating Room A' },
  { id: 'f2_crash_or1', kind: 'defibrillator_cart', floor: 1, x: -35.0, z: 11.2, rotY: Math.PI / 2, roomLabel: 'Operating Room A' },
  { id: 'f2_xray_or1', kind: 'xray_lightbox', floor: 1, x: -20.8, z: 17.0, rotY: Math.PI / 2, roomLabel: 'Operating Room A' },
  { id: 'f2_surg_or2', kind: 'surgery_table', floor: 1, x: -29.5, z: -3.5, rotY: Math.PI / 2, roomLabel: 'Operating Room B' },
  { id: 'f2_ecg_or2', kind: 'ecg_monitor', floor: 1, x: -34.2, z: -1.5, rotY: 0.7, roomLabel: 'Operating Room B' },
  { id: 'f2_iv_or2', kind: 'iv_stand', floor: 1, x: -25.5, z: -7.5, rotY: 0, roomLabel: 'Operating Room B' },
  { id: 'f2_scr_or2', kind: 'privacy_screen', floor: 1, x: -22.2, z: -1.5, rotY: Math.PI / 2, roomLabel: 'Operating Room B' },
  { id: 'f2_sink_or', kind: 'washbasin', floor: 1, x: -20.6, z: -21.0, rotY: Math.PI / 2, roomLabel: 'Scrub Bay' },
  { id: 'f2_cab_or2', kind: 'medicine_cabinet', floor: 1, x: -36.0, z: -17.0, rotY: Math.PI / 2, roomLabel: 'Scrub Bay' },
  { id: 'f2_cab_or3', kind: 'medicine_cabinet', floor: 1, x: -36.0, z: -24.5, rotY: Math.PI / 2, roomLabel: 'Scrub Bay' },
  { id: 'f2_bin_or2', kind: 'biohazard_bin', floor: 1, x: -23.5, z: -26.5, rotY: 0, roomLabel: 'Scrub Bay' },
  { id: 'f2_laundry_or', kind: 'laundry_cart', floor: 1, x: -30.0, z: -28.5, rotY: 0, roomLabel: 'Scrub Bay' },
  { id: 'f2_bed_prep', kind: 'hospital_bed', floor: 1, x: -32.0, z: 27.0, rotY: Math.PI / 2, roomLabel: 'Pre-Op Bay' },
  { id: 'f2_ns_prep', kind: 'nightstand', floor: 1, x: -34.5, z: 23.6, rotY: Math.PI / 2, roomLabel: 'Pre-Op Bay' },
  { id: 'f2_chair_prep', kind: 'office_chair', floor: 1, x: -24.0, z: 27.0, rotY: -0.8, roomLabel: 'Pre-Op Bay' },

  // Floor 2 East Wing: Patient Wards 201–204
  { id: 'f2_bed_w1', kind: 'hospital_bed', floor: 1, x: 32.5, z: 25.0, rotY: -Math.PI / 2, roomLabel: 'Ward 201' },
  { id: 'f2_ns_w1', kind: 'nightstand', floor: 1, x: 34.5, z: 21.6, rotY: -Math.PI / 2, roomLabel: 'Ward 201' },
  { id: 'f2_iv_w1', kind: 'iv_stand', floor: 1, x: 28.5, z: 22.0, rotY: 0, roomLabel: 'Ward 201' },
  { id: 'f2_scr_w1', kind: 'privacy_screen', floor: 1, x: 30.0, z: 18.8, rotY: 0, roomLabel: 'Ward 201' },
  { id: 'f2_bed_w2', kind: 'hospital_bed', floor: 1, x: 32.5, z: 13.5, rotY: -Math.PI / 2, roomLabel: 'Ward 202' },
  { id: 'f2_chair_w2', kind: 'office_chair', floor: 1, x: 24.0, z: 13.5, rotY: 1.2, roomLabel: 'Ward 202' },
  { id: 'f2_lock_w2', kind: 'patient_locker', floor: 1, x: 21.0, z: 27.5, rotY: Math.PI / 2, roomLabel: 'Ward 202' },
  { id: 'f2_bed_w3', kind: 'hospital_bed', floor: 1, x: 32.5, z: 1.5, rotY: -Math.PI / 2, roomLabel: 'Ward 203' },
  { id: 'f2_oxy_w3', kind: 'oxygen_tank', floor: 1, x: 35.5, z: 5.0, rotY: 0, roomLabel: 'Ward 203' },
  { id: 'f2_sink_w3', kind: 'washbasin', floor: 1, x: 20.6, z: 0.0, rotY: Math.PI / 2, roomLabel: 'Ward 203' },
  { id: 'f2_bed_w4', kind: 'hospital_bed', floor: 1, x: 32.5, z: -10.5, rotY: -Math.PI / 2, roomLabel: 'Ward 204' },
  { id: 'f2_ns_w4', kind: 'nightstand', floor: 1, x: 34.5, z: -14.0, rotY: -Math.PI / 2, roomLabel: 'Ward 204' },
  { id: 'f2_str_w4', kind: 'stretcher', floor: 1, x: 23.0, z: -19.5, rotY: 0.4, roomLabel: '2F East Annex' },
  { id: 'f2_cab_w4', kind: 'medicine_cabinet', floor: 1, x: 36.0, z: -24.5, rotY: -Math.PI / 2, roomLabel: '2F East Annex' },
  { id: 'f2_laundry_w4', kind: 'laundry_cart', floor: 1, x: 29.5, z: -28.8, rotY: 0, roomLabel: '2F East Annex' },
  { id: 'f2_wc_w4', kind: 'wheelchair', floor: 1, x: 24.5, z: -4.0, rotY: -2.1, roomLabel: '2F East Hall' },

  // ================= FLOOR 3 (y = 14.4): ICU, RADIOLOGY X-RAY, LAB & DIRECTOR ARCHIVE =================
  // Floor 3 Chief Archive & Central Hall
  { id: 'f3_desk_arc', kind: 'reception_desk', floor: 2, x: -1.0, z: 20.0, rotY: Math.PI, roomLabel: 'Chief Archive' },
  { id: 'f3_chair_arc1', kind: 'office_chair', floor: 2, x: -2.6, z: 23.2, rotY: 0.2, roomLabel: 'Chief Archive' },
  { id: 'f3_chair_arc2', kind: 'office_chair', floor: 2, x: 1.6, z: 23.2, rotY: -0.3, roomLabel: 'Chief Archive' },
  { id: 'f3_skel_arc', kind: 'skeleton_stand', floor: 2, x: -14.0, z: 22.0, rotY: 0.6, roomLabel: 'Director Study' },
  { id: 'f3_plant_arc', kind: 'dead_plant', floor: 2, x: 14.0, z: 22.0, rotY: 0, roomLabel: 'Director Study' },
  { id: 'f3_cab_arc1', kind: 'medicine_cabinet', floor: 2, x: -12.0, z: 29.8, rotY: Math.PI, roomLabel: 'Chief Archive' },
  { id: 'f3_file_arc1', kind: 'filing_cabinet', floor: 2, x: -7.5, z: 29.8, rotY: Math.PI, roomLabel: 'Chief Archive' },
  { id: 'f3_cab_arc2', kind: 'medicine_cabinet', floor: 2, x: -3.0, z: 29.8, rotY: Math.PI, roomLabel: 'Chief Archive' },
  { id: 'f3_cab_arc3', kind: 'medicine_cabinet', floor: 2, x: 3.5, z: 29.8, rotY: Math.PI, roomLabel: 'Chief Archive' },
  { id: 'f3_file_arc2', kind: 'filing_cabinet', floor: 2, x: 8.0, z: 29.8, rotY: Math.PI, roomLabel: 'Chief Archive' },
  { id: 'f3_cab_arc4', kind: 'medicine_cabinet', floor: 2, x: 12.5, z: 29.8, rotY: Math.PI, roomLabel: 'Chief Archive' },
  { id: 'f3_bench_3f1', kind: 'waiting_bench', floor: 2, x: -10.5, z: 10.5, rotY: Math.PI / 2, roomLabel: '3F Hall' },
  { id: 'f3_bench_3f2', kind: 'waiting_bench', floor: 2, x: 10.5, z: 10.5, rotY: -Math.PI / 2, roomLabel: '3F Hall' },
  { id: 'f3_cool_3f', kind: 'water_cooler', floor: 2, x: -15.5, z: 13.5, rotY: Math.PI / 2, roomLabel: '3F Hall' },
  { id: 'f3_vend_3f', kind: 'vending_machine', floor: 2, x: 15.5, z: 13.5, rotY: -Math.PI / 2, roomLabel: '3F Hall' },
  { id: 'f3_str_3f', kind: 'stretcher', floor: 2, x: 0.0, z: -2.0, rotY: 0.25, roomLabel: '3F Central' },
  { id: 'f3_bin_3f', kind: 'biohazard_bin', floor: 2, x: -5.5, z: -16.0, rotY: 0, roomLabel: '3F North Hall' },
  { id: 'f3_mop_3f', kind: 'mop_bucket', floor: 2, x: 3.5, z: -18.0, rotY: -0.4, roomLabel: '3F North Hall' },
  { id: 'f3_ext_3f', kind: 'fire_extinguisher', floor: 2, x: -15.5, z: -26.0, rotY: 0, roomLabel: '3F North Hall' },
  { id: 'f3_crate_3f', kind: 'supply_crate', floor: 2, x: -12.0, z: -29.2, rotY: 0.15, roomLabel: '3F Storeroom' },
  { id: 'f3_barrel_3f', kind: 'biohazard_barrel', floor: 2, x: -8.5, z: -29.2, rotY: 0, roomLabel: '3F Storeroom' },

  // Floor 3 West Wing: Intensive Care (ICU) & Quarantine
  { id: 'f3_bed_icu1', kind: 'hospital_bed', floor: 2, x: -32.5, z: 24.5, rotY: Math.PI / 2, roomLabel: 'ICU Pod A' },
  { id: 'f3_ns_icu1', kind: 'nightstand', floor: 2, x: -34.6, z: 21.0, rotY: Math.PI / 2, roomLabel: 'ICU Pod A' },
  { id: 'f3_ecg_icu1', kind: 'ecg_monitor', floor: 2, x: -34.0, z: 28.0, rotY: 0.5, roomLabel: 'ICU Pod A' },
  { id: 'f3_oxy_icu1', kind: 'oxygen_tank', floor: 2, x: -28.0, z: 28.5, rotY: 0, roomLabel: 'ICU Pod A' },
  { id: 'f3_crash_icu', kind: 'defibrillator_cart', floor: 2, x: -22.0, z: 26.5, rotY: Math.PI, roomLabel: 'ICU Station' },
  { id: 'f3_bed_icu2', kind: 'hospital_bed', floor: 2, x: -32.5, z: 10.5, rotY: Math.PI / 2, roomLabel: 'ICU Pod B' },
  { id: 'f3_iv_icu2', kind: 'iv_stand', floor: 2, x: -28.5, z: 7.5, rotY: 0, roomLabel: 'ICU Pod B' },
  { id: 'f3_scr_icu2', kind: 'privacy_screen', floor: 2, x: -30.5, z: 15.2, rotY: 0, roomLabel: 'ICU Pod B' },
  { id: 'f3_bed_icu3', kind: 'hospital_bed', floor: 2, x: -32.5, z: -5.0, rotY: Math.PI / 2, roomLabel: 'ICU Pod C' },
  { id: 'f3_ecg_icu3', kind: 'ecg_monitor', floor: 2, x: -27.5, z: -8.5, rotY: -0.4, roomLabel: 'ICU Pod C' },
  { id: 'f3_wc_icu', kind: 'wheelchair', floor: 2, x: -22.0, z: 3.0, rotY: 1.9, roomLabel: 'ICU Corridor' },
  { id: 'f3_sink_icu', kind: 'washbasin', floor: 2, x: -20.6, z: 18.0, rotY: Math.PI / 2, roomLabel: 'ICU Scrub' },
  { id: 'f3_str_icu', kind: 'stretcher', floor: 2, x: -26.0, z: -21.5, rotY: 0, roomLabel: 'Isolation Bay' },
  { id: 'f3_bin_icu', kind: 'biohazard_bin', floor: 2, x: -34.5, z: -28.5, rotY: 0, roomLabel: 'Isolation Bay' },
  { id: 'f3_barrel_icu', kind: 'biohazard_barrel', floor: 2, x: -29.5, z: -29.5, rotY: 0, roomLabel: 'Isolation Bay' },
  { id: 'f3_cab_icu', kind: 'medicine_cabinet', floor: 2, x: -36.0, z: -18.5, rotY: Math.PI / 2, roomLabel: 'Isolation Bay' },

  // Floor 3 East Wing: X-Ray Radiology, Specimen Vault & Quarantine Room
  { id: 'f3_xray_1', kind: 'xray_lightbox', floor: 2, x: 35.8, z: 24.0, rotY: -Math.PI / 2, roomLabel: 'Radiology A' },
  { id: 'f3_surg_xray1', kind: 'surgery_table', floor: 2, x: 29.5, z: 22.5, rotY: 0, roomLabel: 'Radiology A' },
  { id: 'f3_ecg_xray1', kind: 'ecg_monitor', floor: 2, x: 24.5, z: 25.0, rotY: -0.4, roomLabel: 'Radiology Console' },
  { id: 'f3_xray_2', kind: 'xray_lightbox', floor: 2, x: 35.8, z: 11.0, rotY: -Math.PI / 2, roomLabel: 'Radiology B' },
  { id: 'f3_surg_xray2', kind: 'surgery_table', floor: 2, x: 29.5, z: 9.0, rotY: Math.PI / 2, roomLabel: 'Radiology B' },
  { id: 'f3_skel_rad', kind: 'skeleton_stand', floor: 2, x: 22.0, z: 28.5, rotY: -0.6, roomLabel: 'Radiology Lab' },
  { id: 'f3_cab_spec1', kind: 'medicine_cabinet', floor: 2, x: 36.0, z: -1.0, rotY: -Math.PI / 2, roomLabel: 'Specimen Vault' },
  { id: 'f3_cab_spec2', kind: 'medicine_cabinet', floor: 2, x: 36.0, z: -8.5, rotY: -Math.PI / 2, roomLabel: 'Specimen Vault' },
  { id: 'f3_desk_spec', kind: 'reception_desk', floor: 2, x: 24.5, z: -3.5, rotY: -Math.PI / 2, roomLabel: 'Lab Office' },
  { id: 'f3_chair_spec', kind: 'office_chair', floor: 2, x: 28.0, z: -3.5, rotY: -Math.PI / 2, roomLabel: 'Lab Office' },
  { id: 'f3_file_spec', kind: 'filing_cabinet', floor: 2, x: 21.0, z: 14.5, rotY: Math.PI / 2, roomLabel: 'Lab Office' },
  { id: 'f3_bed_3e', kind: 'hospital_bed', floor: 2, x: 32.0, z: -22.5, rotY: -Math.PI / 2, roomLabel: 'Quarantine Room' },
  { id: 'f3_oxy_3e', kind: 'oxygen_tank', floor: 2, x: 23.5, z: -28.0, rotY: 0, roomLabel: 'Quarantine Room' },
  { id: 'f3_bin_3e', kind: 'biohazard_bin', floor: 2, x: 35.0, z: -28.5, rotY: 0, roomLabel: 'Quarantine Room' },
  { id: 'f3_laundry_3e', kind: 'laundry_cart', floor: 2, x: 28.5, z: -29.2, rotY: 0, roomLabel: 'Quarantine Room' },
];

export interface HospitalWallSegment {
  floor: 0 | 1 | 2;
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  height?: number;
}

export const HOSPITAL_INTERIOR_WALLS: HospitalWallSegment[] = [
  // Floor 1 Holding Hall walls (door gap x in [-4.2, 4.2] at z = 16.8)
  { floor: 0, minX: -15.8, maxX: -4.2, minZ: 16.5, maxZ: 17.1 },
  { floor: 0, minX: 4.2, maxX: 15.8, minZ: 16.5, maxZ: 17.1 },
  { floor: 0, minX: -15.8, maxX: -15.2, minZ: 16.8, maxZ: 32.0 },
  { floor: 0, minX: 15.2, maxX: 15.8, minZ: 16.8, maxZ: 32.0 },

  // Floor 1 West ER Wing Divider
  { floor: 0, minX: -18.8, maxX: -18.2, minZ: 12.0, maxZ: 32.0 },
  { floor: 0, minX: -18.8, maxX: -18.2, minZ: -10.0, maxZ: 5.0 },
  { floor: 0, minX: -18.8, maxX: -18.2, minZ: -32.0, maxZ: -17.0 },

  // Floor 1 East Pharmacy/Morgue Divider
  { floor: 0, minX: 18.2, maxX: 18.8, minZ: 12.0, maxZ: 32.0 },
  { floor: 0, minX: 18.2, maxX: 18.8, minZ: -10.0, maxZ: 5.0 },
  { floor: 0, minX: 18.2, maxX: 18.8, minZ: -32.0, maxZ: -17.0 },

  // Floor 2 West Operating Wing Divider
  { floor: 1, minX: -18.8, maxX: -18.2, minZ: 11.0, maxZ: 32.0 },
  { floor: 1, minX: -18.8, maxX: -18.2, minZ: -11.0, maxZ: 4.0 },
  { floor: 1, minX: -18.8, maxX: -18.2, minZ: -32.0, maxZ: -18.0 },

  // Floor 2 East Ward Wing Divider
  { floor: 1, minX: 18.2, maxX: 18.8, minZ: 11.0, maxZ: 32.0 },
  { floor: 1, minX: 18.2, maxX: 18.8, minZ: -11.0, maxZ: 4.0 },
  { floor: 1, minX: 18.2, maxX: 18.8, minZ: -32.0, maxZ: -18.0 },

  // Floor 3 West ICU Wing Divider
  { floor: 2, minX: -18.8, maxX: -18.2, minZ: 10.0, maxZ: 32.0 },
  { floor: 2, minX: -18.8, maxX: -18.2, minZ: -12.0, maxZ: 3.0 },
  { floor: 2, minX: -18.8, maxX: -18.2, minZ: -32.0, maxZ: -19.0 },

  // Floor 3 East Radiology Wing Divider
  { floor: 2, minX: 18.2, maxX: 18.8, minZ: 10.0, maxZ: 32.0 },
  { floor: 2, minX: 18.2, maxX: 18.8, minZ: -12.0, maxZ: 3.0 },
  { floor: 2, minX: 18.2, maxX: 18.8, minZ: -32.0, maxZ: -19.0 },
];

export interface HospitalNavWaypoint {
  id: string;
  floor: 0 | 1 | 2;
  x: number;
  y: number;
  z: number;
  neighbors: string[];
  hidingSpot?: boolean;
  naturalYaw?: number;
  preferredProps?: HospitalPropKind[];
}

export const HOSPITAL_NAV_WAYPOINTS: HospitalNavWaypoint[] = [
  // Floor 1 Navigation + Pro Wall-Aligned Hiding Alcoves (never duplicating large neighbor props!)
  { id: 'f1_hold', floor: 0, x: 0, y: 0, z: 24.0, neighbors: ['f1_door_out'] },
  { id: 'f1_door_out', floor: 0, x: 0, y: 0, z: 13.8, neighbors: ['f1_hold', 'f1_lobby_c', 'f1_er_entry', 'f1_ph_entry'] },
  { id: 'f1_lobby_c', floor: 0, x: 0, y: 0, z: 1.5, neighbors: ['f1_door_out', 'f1_north_c', 'f1_er_entry', 'f1_ph_entry', 'f1_lob_hide_w', 'f1_lob_hide_e'] },
  { id: 'f1_lob_hide_w', floor: 0, x: -16.2, y: 0, z: 9.2, neighbors: ['f1_lobby_c'], hidingSpot: true, naturalYaw: Math.PI / 2, preferredProps: ['water_cooler', 'dead_plant', 'wheelchair', 'fire_extinguisher', 'mop_bucket'] },
  { id: 'f1_lob_hide_e', floor: 0, x: 16.2, y: 0, z: 7.5, neighbors: ['f1_lobby_c'], hidingSpot: true, naturalYaw: -Math.PI / 2, preferredProps: ['filing_cabinet', 'dead_plant', 'office_chair', 'biohazard_bin', 'laundry_cart'] },
  { id: 'f1_north_c', floor: 0, x: 0, y: 0, z: -13.5, neighbors: ['f1_lobby_c', 'f1_stair1_bot', 'f1_er_back', 'f1_ph_back', 'f1_north_hide'] },
  { id: 'f1_north_hide', floor: 0, x: 7.5, y: 0, z: -29.2, neighbors: ['f1_north_c'], hidingSpot: true, naturalYaw: 0, preferredProps: ['supply_crate', 'laundry_cart', 'biohazard_barrel', 'mop_bucket', 'wheelchair'] },
  { id: 'f1_er_entry', floor: 0, x: -21.0, y: 0, z: 8.5, neighbors: ['f1_door_out', 'f1_lobby_c', 'f1_er_bay1', 'f1_er_back'] },
  { id: 'f1_er_bay1', floor: 0, x: -26.5, y: 0, z: 22.0, neighbors: ['f1_er_entry', 'f1_er_back'], hidingSpot: true, naturalYaw: Math.PI / 2, preferredProps: ['nightstand', 'laundry_cart', 'defibrillator_cart', 'iv_stand', 'privacy_screen'] },
  { id: 'f1_er_back', floor: 0, x: -25.0, y: 0, z: -12.0, neighbors: ['f1_er_entry', 'f1_er_bay1', 'f1_north_c', 'f1_er_corner'], hidingSpot: true, naturalYaw: 0, preferredProps: ['wheelchair', 'defibrillator_cart', 'iv_stand', 'biohazard_bin', 'supply_crate'] },
  { id: 'f1_er_corner', floor: 0, x: -30.5, y: 0, z: -29.2, neighbors: ['f1_er_back'], hidingSpot: true, naturalYaw: 0, preferredProps: ['oxygen_tank', 'biohazard_barrel', 'supply_crate', 'laundry_cart', 'mop_bucket'] },
  { id: 'f1_ph_entry', floor: 0, x: 21.0, y: 0, z: 8.5, neighbors: ['f1_door_out', 'f1_lobby_c', 'f1_ph_room', 'f1_ph_back'] },
  { id: 'f1_ph_room', floor: 0, x: 32.0, y: 0, z: 23.0, neighbors: ['f1_ph_entry', 'f1_ph_back'], hidingSpot: true, naturalYaw: Math.PI, preferredProps: ['supply_crate', 'filing_cabinet', 'water_cooler', 'office_chair', 'dead_plant'] },
  { id: 'f1_ph_back', floor: 0, x: 24.0, y: 0, z: -12.5, neighbors: ['f1_ph_entry', 'f1_ph_room', 'f1_north_c', 'f1_morgue'], hidingSpot: true, naturalYaw: -Math.PI / 2, preferredProps: ['skeleton_stand', 'defibrillator_cart', 'wheelchair', 'laundry_cart', 'mop_bucket'] },
  { id: 'f1_morgue', floor: 0, x: 30.8, y: 0, z: -29.5, neighbors: ['f1_ph_back'], hidingSpot: true, naturalYaw: 0, preferredProps: ['biohazard_barrel', 'oxygen_tank', 'biohazard_bin', 'laundry_cart', 'supply_crate'] },
  { id: 'f1_stair1_bot', floor: 0, x: -9.9, y: 0, z: -29.5, neighbors: ['f1_north_c', 's12_mid'] },
  { id: 's12_mid', floor: 0, x: -9.9, y: 3.6, z: -20.0, neighbors: ['f1_stair1_bot', 'f2_stair1_top'] },

  // Floor 2
  { id: 'f2_stair1_top', floor: 1, x: -9.9, y: 7.2, z: -9.5, neighbors: ['s12_mid', 'f2_center', 'f2_or_mid'] },
  { id: 'f2_center', floor: 1, x: 0, y: 7.2, z: 2.0, neighbors: ['f2_stair1_top', 'f2_south', 'f2_or_entry', 'f2_ward_entry', 'f2_stair2_bot'] },
  { id: 'f2_south', floor: 1, x: 0, y: 7.2, z: 21.0, neighbors: ['f2_center', 'f2_alcove_w', 'f2_alcove_e'], hidingSpot: true, naturalYaw: Math.PI, preferredProps: ['wheelchair', 'dead_plant', 'water_cooler', 'office_chair', 'supply_crate'] },
  { id: 'f2_alcove_w', floor: 1, x: -15.6, y: 7.2, z: 22.0, neighbors: ['f2_south'], hidingSpot: true, naturalYaw: Math.PI / 2, preferredProps: ['patient_locker', 'mop_bucket', 'laundry_cart', 'biohazard_bin', 'fire_extinguisher'] },
  { id: 'f2_alcove_e', floor: 1, x: 15.6, y: 7.2, z: 21.5, neighbors: ['f2_south'], hidingSpot: true, naturalYaw: -Math.PI / 2, preferredProps: ['filing_cabinet', 'water_cooler', 'dead_plant', 'office_chair', 'wheelchair'] },
  { id: 'f2_or_entry', floor: 1, x: -21.5, y: 7.2, z: 7.5, neighbors: ['f2_center', 'f2_or_a', 'f2_or_mid'] },
  { id: 'f2_or_a', floor: 1, x: -26.5, y: 7.2, z: 21.0, neighbors: ['f2_or_entry'], hidingSpot: true, naturalYaw: Math.PI / 2, preferredProps: ['nightstand', 'defibrillator_cart', 'oxygen_tank', 'iv_stand', 'laundry_cart'] },
  { id: 'f2_or_mid', floor: 1, x: -24.5, y: 7.2, z: -13.0, neighbors: ['f2_stair1_top', 'f2_or_entry', 'f2_or_corner'], hidingSpot: true, naturalYaw: 0, preferredProps: ['privacy_screen', 'wheelchair', 'ecg_monitor', 'mop_bucket', 'biohazard_bin'] },
  { id: 'f2_or_corner', floor: 1, x: -35.0, y: 7.2, z: -29.2, neighbors: ['f2_or_mid'], hidingSpot: true, naturalYaw: 0, preferredProps: ['biohazard_barrel', 'supply_crate', 'oxygen_tank', 'laundry_cart', 'fire_extinguisher'] },
  { id: 'f2_ward_entry', floor: 1, x: 21.5, y: 7.2, z: 7.5, neighbors: ['f2_center', 'f2_ward_a', 'f2_ward_back'] },
  { id: 'f2_ward_a', floor: 1, x: 26.5, y: 7.2, z: 22.0, neighbors: ['f2_ward_entry', 'f2_ward_back'], hidingSpot: true, naturalYaw: -Math.PI / 2, preferredProps: ['nightstand', 'laundry_cart', 'wheelchair', 'iv_stand', 'dead_plant'] },
  { id: 'f2_ward_back', floor: 1, x: 24.5, y: 7.2, z: -13.0, neighbors: ['f2_ward_entry', 'f2_ward_a', 'f2_stair2_bot', 'f2_ward_corner'], hidingSpot: true, naturalYaw: -Math.PI / 2, preferredProps: ['privacy_screen', 'defibrillator_cart', 'office_chair', 'oxygen_tank', 'mop_bucket'] },
  { id: 'f2_ward_corner', floor: 1, x: 35.0, y: 7.2, z: -29.2, neighbors: ['f2_ward_back'], hidingSpot: true, naturalYaw: 0, preferredProps: ['supply_crate', 'biohazard_barrel', 'biohazard_bin', 'laundry_cart', 'filing_cabinet'] },
  { id: 'f2_stair2_bot', floor: 1, x: 9.9, y: 7.2, z: -29.5, neighbors: ['f2_center', 'f2_ward_back', 's23_mid'] },
  { id: 's23_mid', floor: 1, x: 9.9, y: 10.8, z: -20.0, neighbors: ['f2_stair2_bot', 'f3_stair2_top'] },

  // Floor 3
  { id: 'f3_stair2_top', floor: 2, x: 9.9, y: 14.4, z: -9.5, neighbors: ['s23_mid', 'f3_center', 'f3_xray_back'] },
  { id: 'f3_center', floor: 2, x: 0, y: 14.4, z: 2.0, neighbors: ['f3_stair2_top', 'f3_archive', 'f3_icu_entry', 'f3_xray_entry'] },
  { id: 'f3_archive', floor: 2, x: -7.5, y: 14.4, z: 24.5, neighbors: ['f3_center'], hidingSpot: true, naturalYaw: Math.PI, preferredProps: ['filing_cabinet', 'skeleton_stand', 'dead_plant', 'water_cooler', 'office_chair'] },
  { id: 'f3_icu_entry', floor: 2, x: -21.5, y: 14.4, z: 6.5, neighbors: ['f3_center', 'f3_icu_a', 'f3_icu_back'] },
  { id: 'f3_icu_a', floor: 2, x: -26.5, y: 14.4, z: 18.0, neighbors: ['f3_icu_entry', 'f3_icu_back'], hidingSpot: true, naturalYaw: Math.PI / 2, preferredProps: ['defibrillator_cart', 'nightstand', 'iv_stand', 'laundry_cart', 'ecg_monitor'] },
  { id: 'f3_icu_back', floor: 2, x: -25.0, y: 14.4, z: -14.0, neighbors: ['f3_icu_entry', 'f3_icu_a', 'f3_icu_iso'], hidingSpot: true, naturalYaw: 0, preferredProps: ['wheelchair', 'oxygen_tank', 'privacy_screen', 'mop_bucket', 'biohazard_bin'] },
  { id: 'f3_icu_iso', floor: 2, x: -35.0, y: 14.4, z: -24.5, neighbors: ['f3_icu_back'], hidingSpot: true, naturalYaw: Math.PI / 2, preferredProps: ['biohazard_barrel', 'supply_crate', 'laundry_cart', 'oxygen_tank', 'fire_extinguisher'] },
  { id: 'f3_xray_entry', floor: 2, x: 21.5, y: 14.4, z: 6.5, neighbors: ['f3_center', 'f3_xray_room', 'f3_xray_back'] },
  { id: 'f3_xray_room', floor: 2, x: 26.5, y: 14.4, z: 17.5, neighbors: ['f3_xray_entry', 'f3_xray_back'], hidingSpot: true, naturalYaw: -Math.PI / 2, preferredProps: ['skeleton_stand', 'xray_lightbox', 'defibrillator_cart', 'office_chair', 'filing_cabinet'] },
  { id: 'f3_xray_back', floor: 2, x: 25.0, y: 14.4, z: -15.0, neighbors: ['f3_stair2_top', 'f3_xray_entry', 'f3_xray_back2'], hidingSpot: true, naturalYaw: -Math.PI / 2, preferredProps: ['wheelchair', 'supply_crate', 'dead_plant', 'water_cooler', 'laundry_cart'] },
  { id: 'f3_xray_back2', floor: 2, x: 29.5, y: 14.4, z: -25.0, neighbors: ['f3_xray_back'], hidingSpot: true, naturalYaw: 0, preferredProps: ['nightstand', 'biohazard_barrel', 'biohazard_bin', 'oxygen_tank', 'mop_bucket'] },
];

export function isInsideHoldingRoom(x: number, z: number): boolean {
  return (
    x >= HOLDING_ROOM_BOUNDS.minX &&
    x <= HOLDING_ROOM_BOUNDS.maxX &&
    z >= HOLDING_ROOM_BOUNDS.minZ &&
    z <= HOLDING_ROOM_BOUNDS.maxZ
  );
}

/**
 * Checks 2D segment-AABB intersection against interior walls on a given floor.
 * Returns true if line of sight is unobstructed by interior partitions.
 */
export function hasHospitalLineOfSight(
  floorIdx: 0 | 1 | 2,
  x1: number,
  z1: number,
  x2: number,
  z2: number
): boolean {
  const dx = x2 - x1;
  const dz = z2 - z1;
  for (const w of HOSPITAL_INTERIOR_WALLS) {
    if (w.floor !== floorIdx) continue;
    let t0 = 0;
    let t1 = 1;
    const checks: Array<[number, number]> = [
      [-dx, x1 - w.minX],
      [dx, w.maxX - x1],
      [-dz, z1 - w.minZ],
      [dz, w.maxZ - z1],
    ];
    let hit = true;
    for (const [p, q] of checks) {
      if (Math.abs(p) < 1e-6) {
        if (q < 0) {
          hit = false;
          break;
        }
      } else {
        const r = q / p;
        if (p < 0) {
          if (r > t1) {
            hit = false;
            break;
          }
          if (r > t0) t0 = r;
        } else {
          if (r < t0) {
            hit = false;
            break;
          }
          if (r < t1) t1 = r;
        }
      }
    }
    if (hit && t0 <= t1) return false;
  }
  return true;
}

export function resolveHospitalFloorY(x: number, z: number, currentY: number): number {
  for (const sw of HOSPITAL_STAIRWELLS) {
    if (
      x >= sw.minX &&
      x <= sw.maxX &&
      z >= sw.zStart &&
      z <= sw.zEnd &&
      currentY >= sw.yStart - 1.4 &&
      currentY <= sw.yEnd + 1.6
    ) {
      const t = Math.max(0, Math.min(1, (z - sw.zStart) / (sw.zEnd - sw.zStart)));
      return sw.yStart + t * (sw.yEnd - sw.yStart);
    }
  }

  if (currentY >= 11.4) {
    const sw23 = HOSPITAL_STAIRWELLS[1];
    if (x >= sw23.minX && x <= sw23.maxX && z >= sw23.zStart && z <= sw23.zEnd - 0.6) {
      const t = Math.max(0, Math.min(1, (z - sw23.zStart) / (sw23.zEnd - sw23.zStart)));
      return sw23.yStart + t * (sw23.yEnd - sw23.yStart);
    }
    return HOSPITAL_BOUNDS.floorHeights[2];
  }

  if (currentY >= 4.4) {
    const sw12 = HOSPITAL_STAIRWELLS[0];
    if (x >= sw12.minX && x <= sw12.maxX && z >= sw12.zStart && z <= sw12.zEnd - 0.6) {
      const t = Math.max(0, Math.min(1, (z - sw12.zStart) / (sw12.zEnd - sw12.zStart)));
      return sw12.yStart + t * (sw12.yEnd - sw12.yStart);
    }
    return HOSPITAL_BOUNDS.floorHeights[1];
  }

  return HOSPITAL_BOUNDS.floorHeights[0];
}

export function getHospitalFloorIndexFromY(y: number): 0 | 1 | 2 {
  if (y >= 11.2) return 2;
  if (y >= 4.2) return 1;
  return 0;
}

export function resolveHospitalCollisions(
  pos: { x: number; y: number; z: number },
  radius: number,
  options: { isSeekerLockedInHolding?: boolean; preventReentryHolding?: boolean }
): void {
  pos.x = Math.max(HOSPITAL_BOUNDS.minX + radius, Math.min(HOSPITAL_BOUNDS.maxX - radius, pos.x));
  pos.z = Math.max(HOSPITAL_BOUNDS.minZ + radius, Math.min(HOSPITAL_BOUNDS.maxZ - radius, pos.z));

  const floorIdx = getHospitalFloorIndexFromY(pos.y);

  if (options.isSeekerLockedInHolding && floorIdx === 0) {
    pos.x = Math.max(HOLDING_ROOM_BOUNDS.minX + radius, Math.min(HOLDING_ROOM_BOUNDS.maxX - radius, pos.x));
    pos.z = Math.max(HOLDING_ROOM_BOUNDS.doorZ + radius + 0.4, Math.min(HOLDING_ROOM_BOUNDS.maxZ - radius, pos.z));
    return;
  }

  if (options.preventReentryHolding && floorIdx === 0) {
    if (
      pos.x > HOLDING_ROOM_BOUNDS.minX - radius &&
      pos.x < HOLDING_ROOM_BOUNDS.maxX + radius &&
      pos.z > HOLDING_ROOM_BOUNDS.doorZ - radius - 0.35 &&
      pos.z < HOLDING_ROOM_BOUNDS.doorZ + 1.4
    ) {
      pos.z = HOLDING_ROOM_BOUNDS.doorZ - radius - 0.35;
    }
  }

  for (const w of HOSPITAL_INTERIOR_WALLS) {
    if (w.floor !== floorIdx) continue;
    const minX = w.minX - radius;
    const maxX = w.maxX + radius;
    const minZ = w.minZ - radius;
    const maxZ = w.maxZ + radius;
    if (pos.x > minX && pos.x < maxX && pos.z > minZ && pos.z < maxZ) {
      const penLeft = pos.x - minX;
      const penRight = maxX - pos.x;
      const penBack = pos.z - minZ;
      const penFront = maxZ - pos.z;
      const m = Math.min(penLeft, penRight, penBack, penFront);
      if (m === penLeft) pos.x = minX;
      else if (m === penRight) pos.x = maxX;
      else if (m === penBack) pos.z = minZ;
      else pos.z = maxZ;
    }
  }
}
