import { Injectable } from '@angular/core';
import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  getDocs,
  onSnapshot,
  orderBy,
  query,
  runTransaction,
  Unsubscribe,
  updateDoc
} from 'firebase/firestore';
import { BehaviorSubject, Observable } from 'rxjs';
import {
  AuditAction,
  AuditLogEntry,
  CartItem,
  FieldChange,
  GeekProduct,
  OrderItem,
  ProductCategory,
  StoreOrder
} from '../interfaces/product.interface';
import { FirebaseService } from './firebase.service';

const DEFAULT_IMG = 'https://placehold.co/600x400/161b22/58a6ff?text=Geek+Item';

const SEED_PRODUCTS: GeekProduct[] = [
  {
    name: 'Figura Nendoroid Guerrero Galáctico',
    franchise: 'Dragon Ball',
    categories: ['Figuras', 'Coleccionables'],
    price: 54.99,
    stock: 8,
    maxPerOrder: 3,
    soldCount: 4,
    imageUrls: [
      'https://placehold.co/600x400/161b22/58a6ff?text=Figura+Vista+1',
      'https://placehold.co/600x400/161b22/3fb950?text=Figura+Vista+2'
    ],
    description: 'Figura articulada de PVC de 10 cm con rostros intercambiables y base.',
    featured: true
  },
  {
    name: 'Keycaps Mecánicos Retro Synthwave',
    franchise: 'Setup & Tech',
    categories: ['Gaming & Setup', 'Coleccionables'],
    price: 39.5,
    stock: 15,
    maxPerOrder: 0,
    soldCount: 7,
    imageUrls: ['https://placehold.co/600x400/161b22/bc8cff?text=Keycaps+Retro'],
    description: 'Set de teclas PBT de perfil Cherry con leyendas en contraste neón.',
    featured: true
  },
  {
    name: 'Tomo Integral Crónicas del Cosmos',
    franchise: 'Sci-Fi Manga',
    categories: ['Manga & Cómics'],
    price: 24.0,
    stock: 12,
    maxPerOrder: 5,
    soldCount: 2,
    imageUrls: ['https://placehold.co/600x400/161b22/3fb950?text=Edicion+Manga'],
    description: 'Edición de tapa dura con páginas a color y guía de personajes.',
    featured: false
  }
];

@Injectable({
  providedIn: 'root'
})
export class ProductService {
  private readonly productsSubject = new BehaviorSubject<GeekProduct[]>([]);
  private readonly ordersSubject = new BehaviorSubject<StoreOrder[]>([]);
  private readonly auditLogsSubject = new BehaviorSubject<AuditLogEntry[]>([]);

  private unsubProducts: Unsubscribe | null = null;
  private unsubOrders: Unsubscribe | null = null;
  private unsubLogs: Unsubscribe | null = null;

  constructor(private readonly firebase: FirebaseService) {
    this.listenToProducts();
    this.listenToOrders();
    this.listenToAuditLogs();
  }

  getProducts$(): Observable<GeekProduct[]> {
    return this.productsSubject.asObservable();
  }

  getOrders$(): Observable<StoreOrder[]> {
    return this.ordersSubject.asObservable();
  }

  getAuditLogs$(): Observable<AuditLogEntry[]> {
    return this.auditLogsSubject.asObservable();
  }

  /** Devuelve el máximo permitido en una sola compra (respeta stock y maxPerOrder si es > 0). */
  getMaxAllowedQuantity(product: GeekProduct): number {
    const stock = Math.max(0, Number(product.stock ?? 0));
    const limit = Number(product.maxPerOrder ?? 0);
    if (limit > 0) {
      return Math.min(stock, limit);
    }
    return stock;
  }

  private normalizeProduct(id: string, raw: Record<string, unknown>): GeekProduct {
    const rawCats: ProductCategory[] = Array.isArray(raw['categories'])
      ? (raw['categories'] as ProductCategory[])
      : typeof raw['category'] === 'string' && raw['category']
        ? [raw['category'] as ProductCategory]
        : ['Coleccionables'];

    const rawImgs = Array.isArray(raw['imageUrls'])
      ? (raw['imageUrls'] as string[]).map(u => (u ?? '').trim()).filter(Boolean).slice(0, 4)
      : typeof raw['imageUrl'] === 'string' && raw['imageUrl'].trim()
        ? [raw['imageUrl'].trim()]
        : [];

    return {
      id,
      name: String(raw['name'] ?? ''),
      franchise: String(raw['franchise'] ?? ''),
      categories: rawCats.length ? rawCats : ['Coleccionables'],
      price: Number(raw['price'] ?? 0),
      stock: Number(raw['stock'] ?? 0),
      maxPerOrder: Math.max(0, Number(raw['maxPerOrder'] ?? 0)),
      soldCount: Number(raw['soldCount'] ?? 0),
      imageUrls: rawImgs,
      description: String(raw['description'] ?? ''),
      featured: Boolean(raw['featured'])
    };
  }

  private buildPayload(product: GeekProduct, existingSoldCount = 0): Omit<GeekProduct, 'id'> {
    const cleanImages = (product.imageUrls ?? [])
      .slice(0, 4)
      .map(url => (url ?? '').trim())
      .filter(Boolean);

    const cleanCategories: ProductCategory[] = product.categories?.length
      ? [...product.categories]
      : ['Coleccionables'];

    return {
      name: product.name.trim(),
      franchise: product.franchise.trim(),
      categories: cleanCategories,
      price: Number(product.price),
      stock: Math.max(0, Number(product.stock)),
      maxPerOrder: Math.max(0, Number(product.maxPerOrder ?? 0)),
      soldCount: Math.max(0, Number(product.soldCount ?? existingSoldCount)),
      imageUrls: cleanImages,
      description: (product.description ?? '').trim(),
      featured: Boolean(product.featured)
    };
  }

  private formatLimitLabel(limit?: number): string {
    return limit && limit > 0 ? `${limit} uds/compra` : 'Sin límite';
  }

  private diffProducts(oldProd: GeekProduct, newPayload: Omit<GeekProduct, 'id'>): FieldChange[] {
    const changes: FieldChange[] = [];

    const compare = (label: string, oldVal: unknown, newVal: unknown) => {
      const a = String(oldVal ?? '');
      const b = String(newVal ?? '');
      if (a !== b) {
        changes.push({ field: label, oldValue: a || '(vacío)', newValue: b || '(vacío)' });
      }
    };

    compare('Nombre', oldProd.name, newPayload.name);
    compare('Franquicia', oldProd.franchise, newPayload.franchise);
    compare('Categorías', oldProd.categories.join(', '), newPayload.categories.join(', '));
    compare('Precio', oldProd.price, newPayload.price);
    compare('Stock', oldProd.stock, newPayload.stock);
    compare(
      'Límite por compra',
      this.formatLimitLabel(oldProd.maxPerOrder),
      this.formatLimitLabel(newPayload.maxPerOrder)
    );
    compare('Descripción', oldProd.description, newPayload.description);
    compare('Imágenes', oldProd.imageUrls.join(' | '), newPayload.imageUrls.join(' | '));

    return changes;
  }

  private async writeAuditLog(
    action: AuditAction,
    productId: string,
    productName: string,
    changes: FieldChange[]
  ): Promise<void> {
    const logsRef = collection(this.firebase.db, 'audit_logs');
    const entry: AuditLogEntry = {
      action,
      productId,
      productName,
      timestamp: new Date().toISOString(),
      changes
    };
    await addDoc(logsRef, entry);
  }

  getPrimaryImage(product: GeekProduct): string {
    return product.imageUrls?.[0] || DEFAULT_IMG;
  }

  private listenToProducts(): void {
    const productsRef = collection(this.firebase.db, 'products');
    const q = query(productsRef, orderBy('name'));

    this.unsubProducts = onSnapshot(q, snapshot => {
      const items = snapshot.docs.map(d =>
        this.normalizeProduct(d.id, d.data() as Record<string, unknown>)
      );
      this.productsSubject.next(items);
    });
  }

  private listenToOrders(): void {
    const ordersRef = collection(this.firebase.db, 'orders');
    const q = query(ordersRef, orderBy('createdAt', 'desc'));

    this.unsubOrders = onSnapshot(q, snapshot => {
      const items: StoreOrder[] = snapshot.docs.map(d => {
        const data = d.data() as Record<string, unknown>;
        return {
          id: d.id,
          createdAt: String(data['createdAt'] ?? ''),
          items: Array.isArray(data['items']) ? (data['items'] as OrderItem[]) : [],
          total: Number(data['total'] ?? 0)
        };
      });
      this.ordersSubject.next(items);
    });
  }

  private listenToAuditLogs(): void {
    const logsRef = collection(this.firebase.db, 'audit_logs');
    const q = query(logsRef, orderBy('timestamp', 'desc'));

    this.unsubLogs = onSnapshot(q, snapshot => {
      const items: AuditLogEntry[] = snapshot.docs.map(d => {
        const data = d.data() as Record<string, unknown>;
        return {
          id: d.id,
          action: (data['action'] as AuditAction) ?? 'update',
          productId: String(data['productId'] ?? ''),
          productName: String(data['productName'] ?? ''),
          timestamp: String(data['timestamp'] ?? ''),
          changes: Array.isArray(data['changes']) ? (data['changes'] as FieldChange[]) : []
        };
      });
      this.auditLogsSubject.next(items);
    });
  }

  async fetchProductsOnce(): Promise<GeekProduct[]> {
    const productsRef = collection(this.firebase.db, 'products');
    const q = query(productsRef, orderBy('name'));
    const snapshot = await getDocs(q);
    const items = snapshot.docs.map(d =>
      this.normalizeProduct(d.id, d.data() as Record<string, unknown>)
    );
    this.productsSubject.next(items);
    return items;
  }

  async fetchOrdersOnce(): Promise<StoreOrder[]> {
    const ordersRef = collection(this.firebase.db, 'orders');
    const q = query(ordersRef, orderBy('createdAt', 'desc'));
    const snapshot = await getDocs(q);
    const items: StoreOrder[] = snapshot.docs.map(d => {
      const data = d.data() as Record<string, unknown>;
      return {
        id: d.id,
        createdAt: String(data['createdAt'] ?? ''),
        items: Array.isArray(data['items']) ? (data['items'] as OrderItem[]) : [],
        total: Number(data['total'] ?? 0)
      };
    });
    this.ordersSubject.next(items);
    return items;
  }

  async fetchAuditLogsOnce(): Promise<AuditLogEntry[]> {
    const logsRef = collection(this.firebase.db, 'audit_logs');
    const q = query(logsRef, orderBy('timestamp', 'desc'));
    const snapshot = await getDocs(q);
    const items: AuditLogEntry[] = snapshot.docs.map(d => {
      const data = d.data() as Record<string, unknown>;
      return {
        id: d.id,
        action: (data['action'] as AuditAction) ?? 'update',
        productId: String(data['productId'] ?? ''),
        productName: String(data['productName'] ?? ''),
        timestamp: String(data['timestamp'] ?? ''),
        changes: Array.isArray(data['changes']) ? (data['changes'] as FieldChange[]) : []
      };
    });
    this.auditLogsSubject.next(items);
    return items;
  }

  async addProduct(product: GeekProduct): Promise<void> {
    const productsRef = collection(this.firebase.db, 'products');
    const payload = this.buildPayload(product, 0);
    const createdRef = await addDoc(productsRef, payload);

    await this.writeAuditLog('create', createdRef.id, payload.name, [
      { field: 'Nombre', oldValue: '—', newValue: payload.name },
      { field: 'Precio', oldValue: '—', newValue: `${payload.price} €` },
      { field: 'Stock inicial', oldValue: '—', newValue: String(payload.stock) },
      {
        field: 'Límite por compra',
        oldValue: '—',
        newValue: this.formatLimitLabel(payload.maxPerOrder)
      },
      { field: 'Categorías', oldValue: '—', newValue: payload.categories.join(', ') }
    ]);
  }

  async updateProduct(id: string, product: GeekProduct): Promise<void> {
    const current = this.productsSubject.value.find(p => p.id === id);
    const payload = this.buildPayload(product, current?.soldCount ?? 0);
    const docRef = doc(this.firebase.db, 'products', id);
    await updateDoc(docRef, payload);

    const changes = current
      ? this.diffProducts(current, payload)
      : [{ field: 'Producto', oldValue: 'Anterior', newValue: payload.name }];

    await this.writeAuditLog('update', id, payload.name, changes);
  }

  async deleteProduct(product: GeekProduct): Promise<void> {
    if (!product.id) return;
    const docRef = doc(this.firebase.db, 'products', product.id);
    await deleteDoc(docRef);

    await this.writeAuditLog('delete', product.id, product.name, [
      { field: 'Estado', oldValue: 'Activo en catálogo', newValue: 'Eliminado' },
      { field: 'Stock previo', oldValue: String(product.stock), newValue: '0' }
    ]);
  }

  async processCheckout(cartItems: CartItem[]): Promise<StoreOrder> {
    if (!cartItems.length) {
      throw new Error('El carrito está vacío.');
    }

    const nowIso = new Date().toISOString();
    const orderItems: OrderItem[] = [];
    let total = 0;

    await runTransaction(this.firebase.db, async transaction => {
      const snapshots: Array<{
        ref: ReturnType<typeof doc>;
        cartItem: CartItem;
        currentStock: number;
        currentSold: number;
        prodName: string;
        unitPrice: number;
      }> = [];

      for (const item of cartItems) {
        if (!item.product.id) continue;
        const prodRef = doc(this.firebase.db, 'products', item.product.id);
        const snap = await transaction.get(prodRef);
        if (!snap.exists()) {
          throw new Error(`El producto "${item.product.name}" ya no existe.`);
        }
        const data = snap.data() as Record<string, unknown>;
        const currentStock = Number(data['stock'] ?? 0);
        const currentMaxPerOrder = Number(data['maxPerOrder'] ?? 0);
        const currentSold = Number(data['soldCount'] ?? 0);
        const prodName = String(data['name'] ?? item.product.name);
        const unitPrice = Number(data['price'] ?? item.product.price);

        if (currentMaxPerOrder > 0 && item.quantity > currentMaxPerOrder) {
          throw new Error(
            `"${prodName}" permite como máximo ${currentMaxPerOrder} unidades por compra.`
          );
        }

        if (item.quantity > currentStock) {
          throw new Error(`Stock insuficiente para "${prodName}" (disponible: ${currentStock}).`);
        }

        snapshots.push({
          ref: prodRef,
          cartItem: item,
          currentStock,
          currentSold,
          prodName,
          unitPrice
        });
      }

      for (const entry of snapshots) {
        const nextStock = entry.currentStock - entry.cartItem.quantity;
        const nextSold = entry.currentSold + entry.cartItem.quantity;

        transaction.update(entry.ref, {
          stock: nextStock,
          soldCount: nextSold
        });

        orderItems.push({
          productId: entry.cartItem.product.id!,
          name: entry.prodName,
          price: entry.unitPrice,
          quantity: entry.cartItem.quantity
        });
        total += entry.unitPrice * entry.cartItem.quantity;
      }
    });

    const orderPayload: StoreOrder = {
      createdAt: nowIso,
      items: orderItems,
      total: Number(total.toFixed(2))
    };

    const orderDoc = await addDoc(collection(this.firebase.db, 'orders'), orderPayload);

    for (const oi of orderItems) {
      await this.writeAuditLog('sale', oi.productId, oi.name, [
        { field: 'Venta (unidades)', oldValue: '0', newValue: `-${oi.quantity}` },
        { field: 'Subtotal', oldValue: '—', newValue: `${(oi.price * oi.quantity).toFixed(2)} €` }
      ]);
    }

    return { id: orderDoc.id, ...orderPayload };
  }

  async seedInitialProducts(): Promise<void> {
    for (const item of SEED_PRODUCTS) {
      await this.addProduct(item);
    }
  }
}