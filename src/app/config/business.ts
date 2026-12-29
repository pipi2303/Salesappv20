// Build-time defaults. These options affect navigation, never API authorization.
export const brand = import.meta.env.VITE_CRM_NAME?.trim() || 'Sales Monitoring & CRM';
export const defaultProductType = import.meta.env.VITE_CRM_INDUSTRY === 'software' ? 'software' : 'physical';
export const hiddenMenus = new Set<string>(
  (import.meta.env.VITE_CRM_HIDE_MENUS || '').split(',').map((id: string) => id.trim()).filter(Boolean)
);
