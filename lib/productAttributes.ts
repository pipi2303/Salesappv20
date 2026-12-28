import type { ProductType, Prisma } from '@prisma/client';

type Attributes = { productType: ProductType; software?: Prisma.ProductSoftwareAttrsCreateWithoutProductInput };
export function parseProductAttributes(body: Record<string, unknown>, mode: 'create' | ProductType): Attributes | { error: string } {
  const productType = body.productType ?? (mode === 'create' ? 'PHYSICAL' : mode);
  if (mode !== 'create' && mode !== productType) return { error: 'Tipe produk tidak bisa diubah.' };
  if (productType === 'PHYSICAL') {
    if (body.softwareAttrs !== undefined) return { error: 'Produk fisik tidak memakai lisensi.' };
    return { productType };
  }
  if (productType !== 'SOFTWARE' || body.physicalAttrs !== undefined) return { error: 'Tipe produk tidak sesuai.' };
  if (mode !== 'create' && body.softwareAttrs === undefined) return { productType };
  const a = body.softwareAttrs as Record<string, unknown> | undefined;
  if (!a || typeof a.licenseTier !== 'string' || !a.licenseTier.trim()) return { error: 'Tingkat lisensi wajib diisi.' };
  const { billingCycle, deploymentType, modules, seatLimit } = a;
  if (billingCycle !== 'MONTHLY' && billingCycle !== 'YEARLY' && billingCycle !== 'ONE_TIME')
    return { error: 'Siklus tagihan tidak valid.' };
  if (deploymentType != null && deploymentType !== 'CLOUD' && deploymentType !== 'ON_PREMISE' && deploymentType !== 'HYBRID')
    return { error: 'Jenis instalasi tidak valid.' };
  if (modules !== undefined && (!Array.isArray(modules) || modules.some(v => typeof v !== 'string')))
    return { error: 'Daftar modul tidak valid.' };
  if (seatLimit != null && (typeof seatLimit !== 'number' || !Number.isInteger(seatLimit) || seatLimit < 1 || seatLimit > 2147483647))
    return { error: 'Jumlah pengguna harus berupa bilangan bulat positif.' };
  return { productType, software: { licenseTier: a.licenseTier.trim(), billingCycle,
    deploymentType: deploymentType as Prisma.ProductSoftwareAttrsCreateWithoutProductInput['deploymentType'],
    modules: modules as string[] | undefined, seatLimit: seatLimit as number | null | undefined } };
}
