export type ProductCategory =
  | 'Figuras'
  | 'Manga & Cómics'
  | 'Ropa & Accesorios'
  | 'Gaming & Setup'
  | 'Coleccionables';

export interface GeekProduct {
  id?: string;
  name: string;
  franchise: string;
  categories: ProductCategory[];
  price: number;
  stock: number;
  maxPerOrder?: number; // Límite de unidades por compra (0 o sin límite = hasta el stock disponible)
  soldCount?: number;
  imageUrls: string[];
  description: string;
  featured?: boolean;
}

export interface CartItem {
  product: GeekProduct;
  quantity: number;
}

export interface OrderItem {
  productId: string;
  name: string;
  price: number;
  quantity: number;
}

export interface StoreOrder {
  id?: string;
  createdAt: string;
  items: OrderItem[];
  total: number;
}

export type AuditAction = 'create' | 'update' | 'delete' | 'sale';

export interface FieldChange {
  field: string;
  oldValue: string;
  newValue: string;
}

export interface AuditLogEntry {
  id?: string;
  action: AuditAction;
  productId: string;
  productName: string;
  timestamp: string;
  changes: FieldChange[];
}