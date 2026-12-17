export class RequestError extends Error {
  constructor(message:string,public fields:Record<string,string[]>={},public status=0){super(message);}
}
export async function readApiResponse<T>(response:Response):Promise<T>{
  const data:unknown=await response.json().catch(()=>undefined);
  if(!response.ok){
    const payload=data&&typeof data==='object'?data as {error?:unknown;message?:unknown;fields?:Record<string,string[]>}:{};
    const message=[payload.error,payload.message].find((value):value is string=>typeof value==='string'&&!!value.trim());
    const fallback:Record<number,string>={
      401:'Sesi sudah berakhir. Masuk kembali untuk melanjutkan.',
      403:'Akun Anda tidak memiliki izin untuk tindakan ini.',
      413:'Berkas terlalu besar untuk satu unggahan. Pecah berkas menjadi beberapa bagian.',
      429:'Terlalu banyak permintaan. Tunggu sebentar lalu coba lagi.',
      502:'Layanan sedang tidak tersedia. Coba kembali.',
      503:'Layanan sedang tidak tersedia. Coba kembali.',
      504:'Proses melebihi batas waktu. Periksa riwayat batch sebelum mencoba lagi.',
    };
    throw new RequestError(message??fallback[response.status]??'Permintaan gagal. Silakan coba kembali.',payload.fields,response.status);
  }
  if(data===undefined)throw new RequestError('Server mengirim respons yang tidak dapat dibaca. Muat ulang halaman.',{},response.status);
  return data as T;
}
export async function api<T>(path:string,method='GET',value?:unknown):Promise<T>{
  const response=await fetch(path,{method,credentials:'same-origin',cache:'no-store',headers:value instanceof FormData?undefined:{'Content-Type':'application/json'},body:value===undefined?undefined:value instanceof FormData?value:JSON.stringify(value)}).catch(()=>{
    throw new RequestError('Koneksi terputus. Muat ulang untuk memeriksa status sebelum mencoba lagi.');
  });
  return readApiResponse<T>(response);
}
