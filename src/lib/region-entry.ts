export const regionLevels=['PROV','KAB','KOTA'] as const;
export type RegionLevel=(typeof regionLevels)[number];
export const regionEntryLabels={
 kode_dagri:'Kode Kemendagri',kode_bps:'Kode BPS',nama_dagri:'Nama resmi Kemendagri',nama_bps:'Nama resmi BPS',
 level_wilayah:'Tingkat wilayah',kode_provinsi_dagri:'Provinsi induk',nama_region:'Kawasan / pulau',longitude:'Bujur',latitude:'Lintang',
} as const;
export type RegionEntryField=keyof typeof regionEntryLabels;
export type RegionEntryDraft=Record<RegionEntryField,string>;
export type RegionEntryPreview={
 fingerprint:string;rows:{rowNumber:number;code:string;name:string;bps:string;bpsName:string;point:string;state:'ready'|'exists'|'error';messages:string[]}[];
 counts:{ready:number;exists:number;error:number};
};
