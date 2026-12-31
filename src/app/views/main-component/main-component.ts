import {
  ChangeDetectorRef,
  Component,
  ElementRef,
  HostListener,
  NgZone,
  OnInit,
  ViewChild
} from '@angular/core';
import {
  AuditLogEntry,
  CartItem,
  GeekProduct,
  ProductCategory,
  StoreOrder
} from '../../shared/interfaces/product.interface';
import { ProductService } from '../../shared/services/product.service';

type StoreTab = 'catalog' | 'popular';
type ActivityModalTab = 'sales' | 'audit' | 'popular' | 'balance';
type BalanceGroupBy = 'day' | 'month' | 'year';

interface BalanceBarPoint {
  key: string;
  label: string;
  revenue: number;
  ordersCount: number;
  itemsCount: number;
  heightPercent: number;
}

@Component({
  selector: 'app-main-component',
  standalone: false,
  templateUrl: './main-component.html',
  styleUrl: './main-component.css'
})
export class MainComponent implements OnInit {
  @ViewChild('devPanel') private devPanelRef?: ElementRef<HTMLElement>;

  products: GeekProduct[] = [];
  orders: StoreOrder[] = [];
  auditLogs: AuditLogEntry[] = [];

  selectedCategory: 'Todas' | ProductCategory = 'Todas';
  activeStoreTab: StoreTab = 'catalog';
  searchTerm = '';

  readonly categories: ProductCategory[] = [
    'Figuras',
    'Manga & Cómics',
    'Ropa & Accesorios',
    'Gaming & Setup',
    'Coleccionables'
  ];

  imageSlots: string[] = ['', '', '', ''];

  cart: CartItem[] = [];
  checkoutMessage = '';
  isCheckingOut = false;

  devModeEnabled = true;
  editingProductId: string | null = null;
  isSaving = false;
  isRefreshing = false;
  statusLog = '';
  statusError = false;

  selectedProduct: GeekProduct | null = null;
  activeModalImageIndex = 0;

  activityModalOpen = false;
  activityModalTab: ActivityModalTab = 'sales';

  // Configuración del gráfico de Balance (solo Dev)
  balanceGroupBy: BalanceGroupBy = 'day';
  balanceFromDate = ''; // YYYY-MM-DD
  balanceToDate = '';   // YYYY-MM-DD

  formModel: GeekProduct = this.createEmptyProduct();

  constructor(
    private readonly productService: ProductService,
    private readonly cdr: ChangeDetectorRef,
    private readonly ngZone: NgZone
  ) {}

  ngOnInit(): void {
    this.initDefaultBalanceRange();

    this.productService.getProducts$().subscribe(items => {
      this.ngZone.run(() => {
        this.products = items;

        this.cart = this.cart
          .map(c => {
            const fresh = items.find(p => p.id === c.product.id);
            const maxAllowed = fresh ? this.productService.getMaxAllowedQuantity(fresh) : 0;
            if (!fresh || maxAllowed <= 0) return null;
            return {
              product: fresh,
              quantity: Math.min(c.quantity, maxAllowed)
            };
          })
          .filter((x): x is CartItem => x !== null);

        if (this.selectedProduct) {
          const updated = items.find(p => p.id === this.selectedProduct?.id) ?? null;
          if (!updated) {
            this.selectedProduct = null;
            this.activeModalImageIndex = 0;
          } else if (this.filteredProducts.some(p => p.id === updated.id)) {
            this.selectedProduct = updated;
          } else {
            this.selectedProduct = this.filteredProducts[0] ?? null;
            this.activeModalImageIndex = 0;
          }
        }
        this.cdr.detectChanges();
      });
    });

    this.productService.getOrders$().subscribe(list => {
      this.ngZone.run(() => {
        this.orders = list;
        this.cdr.detectChanges();
      });
    });

    this.productService.getAuditLogs$().subscribe(logs => {
      this.ngZone.run(() => {
        this.auditLogs = logs;
        this.cdr.detectChanges();
      });
    });
  }

  private toLocalInputDate(d: Date): string {
    const year = d.getFullYear();
    const month = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
  }

  initDefaultBalanceRange(): void {
    const now = new Date();
    const thirtyDaysAgo = new Date(now);
    thirtyDaysAgo.setDate(now.getDate() - 30);
    this.balanceFromDate = this.toLocalInputDate(thirtyDaysAgo);
    this.balanceToDate = this.toLocalInputDate(now);
  }

  clearBalanceDateRange(): void {
    this.balanceFromDate = '';
    this.balanceToDate = '';
  }

  get filteredBalanceOrders(): StoreOrder[] {
    const fromTime = this.balanceFromDate
      ? new Date(`${this.balanceFromDate}T00:00:00`).getTime()
      : null;
    const toTime = this.balanceToDate
      ? new Date(`${this.balanceToDate}T23:59:59.999`).getTime()
      : null;

    return this.orders.filter(order => {
      const t = new Date(order.createdAt).getTime();
      if (Number.isNaN(t)) return false;
      if (fromTime !== null && !Number.isNaN(fromTime) && t < fromTime) return false;
      if (toTime !== null && !Number.isNaN(toTime) && t > toTime) return false;
      return true;
    });
  }

  get balanceSeries(): BalanceBarPoint[] {
    const grouped = new Map<
      string,
      { key: string; label: string; revenue: number; ordersCount: number; itemsCount: number }
    >();

    const monthNames = [
      'Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun',
      'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'
    ];

    for (const order of this.filteredBalanceOrders) {
      const d = new Date(order.createdAt);
      if (Number.isNaN(d.getTime())) continue;

      const year = d.getFullYear();
      const month = d.getMonth();
      const day = d.getDate();

      let key = '';
      let label = '';

      if (this.balanceGroupBy === 'year') {
        key = `${year}`;
        label = `${year}`;
      } else if (this.balanceGroupBy === 'month') {
        key = `${year}-${String(month + 1).padStart(2, '0')}`;
        label = `${monthNames[month]} ${String(year).slice(-2)}`;
      } else {
        key = `${year}-${String(month + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
        label = `${String(day).padStart(2, '0')}/${String(month + 1).padStart(2, '0')}`;
      }

      const units = (order.items ?? []).reduce((acc, it) => acc + Number(it.quantity ?? 0), 0);
      const current = grouped.get(key);
      if (current) {
        current.revenue += Number(order.total ?? 0);
        current.ordersCount += 1;
        current.itemsCount += units;
      } else {
        grouped.set(key, {
          key,
          label,
          revenue: Number(order.total ?? 0),
          ordersCount: 1,
          itemsCount: units
        });
      }
    }

    const sorted = Array.from(grouped.values()).sort((a, b) => a.key.localeCompare(b.key));
    const maxRevenue = sorted.reduce((max, item) => Math.max(max, item.revenue), 0);

    return sorted.map(item => ({
      ...item,
      revenue: Number(item.revenue.toFixed(2)),
      heightPercent: maxRevenue > 0 ? Math.max(8, Math.round((item.revenue / maxRevenue) * 100)) : 0
    }));
  }

  get filteredBalanceRevenue(): number {
    return this.filteredBalanceOrders.reduce((acc, o) => acc + Number(o.total ?? 0), 0);
  }

  get filteredBalanceUnits(): number {
    return this.filteredBalanceOrders.reduce(
      (acc, o) => acc + (o.items ?? []).reduce((sum, it) => sum + Number(it.quantity ?? 0), 0),
      0
    );
  }

  get popularProducts(): GeekProduct[] {
    return [...this.products].sort((a, b) => (b.soldCount ?? 0) - (a.soldCount ?? 0));
  }

  get filteredProducts(): GeekProduct[] {
    const term = this.searchTerm.trim().toLowerCase();
    const baseList = this.activeStoreTab === 'popular' ? this.popularProducts : this.products;

    return baseList.filter(p => {
      const matchesCategory =
        this.selectedCategory === 'Todas' || p.categories.includes(this.selectedCategory);
      const matchesText =
        !term ||
        p.name.toLowerCase().includes(term) ||
        p.franchise.toLowerCase().includes(term) ||
        p.description.toLowerCase().includes(term) ||
        p.categories.some(c => c.toLowerCase().includes(term));
      return matchesCategory && matchesText;
    });
  }

  get selectedProductPosition(): string {
    if (!this.selectedProduct || !this.filteredProducts.length) return '';
    const idx = this.filteredProducts.findIndex(p => p.id === this.selectedProduct!.id);
    return idx >= 0 ? `${idx + 1} / ${this.filteredProducts.length}` : '';
  }

  get cartTotal(): number {
    return this.cart.reduce((acc, item) => acc + item.product.price * item.quantity, 0);
  }

  get cartCount(): number {
    return this.cart.reduce((acc, item) => acc + item.quantity, 0);
  }

  get totalSalesRevenue(): number {
    return this.orders.reduce((acc, o) => acc + o.total, 0);
  }

  toggleDevMode(): void {
    this.devModeEnabled = !this.devModeEnabled;
    if (!this.devModeEnabled && this.activityModalOpen && this.activityModalTab !== 'popular') {
      this.closeActivityModal();
    }
  }

  getMaxAllowedQuantity(product: GeekProduct): number {
    return this.productService.getMaxAllowedQuantity(product);
  }

  getCartQuantityFor(product: GeekProduct): number {
    return this.cart.find(c => c.product.id === product.id)?.quantity ?? 0;
  }

  canAddMoreToCart(product: GeekProduct): boolean {
    const maxAllowed = this.getMaxAllowedQuantity(product);
    if (maxAllowed <= 0) return false;
    return this.getCartQuantityFor(product) < maxAllowed;
  }

  formatDateTime(iso: string): string {
    if (!iso) return '—';
    const d = new Date(iso);
    return Number.isNaN(d.getTime()) ? iso : d.toLocaleString('es-ES');
  }

  getActionLabel(action: AuditLogEntry['action']): string {
    switch (action) {
      case 'create':
        return 'Añadido';
      case 'update':
        return 'Editado';
      case 'delete':
        return 'Eliminado';
      case 'sale':
        return 'Venta';
    }
  }

  getPrimaryImage(product: GeekProduct): string {
    return this.productService.getPrimaryImage(product);
  }

  getModalImages(product: GeekProduct): string[] {
    return product.imageUrls.length ? product.imageUrls : [this.productService.getPrimaryImage(product)];
  }

  isFormCategorySelected(category: ProductCategory): boolean {
    return this.formModel.categories.includes(category);
  }

  toggleFormCategory(category: ProductCategory): void {
    const exists = this.formModel.categories.includes(category);
    if (exists) {
      this.formModel.categories = this.formModel.categories.filter(c => c !== category);
    } else {
      this.formModel.categories = [...this.formModel.categories, category];
    }
  }

  onFilterChange(): void {
    if (!this.selectedProduct) return;
    const stillVisible = this.filteredProducts.some(p => p.id === this.selectedProduct!.id);
    if (!stillVisible) {
      this.selectedProduct = this.filteredProducts[0] ?? null;
      this.activeModalImageIndex = 0;
    }
  }

  openActivityModal(tab: ActivityModalTab = 'sales'): void {
    if (tab !== 'popular' && !this.devModeEnabled) return;
    this.activityModalTab = tab;
    this.activityModalOpen = true;
  }

  closeActivityModal(): void {
    this.activityModalOpen = false;
  }

  openProductModal(product: GeekProduct): void {
    this.selectedProduct = product;
    this.activeModalImageIndex = 0;
  }

  closeProductModal(): void {
    this.selectedProduct = null;
    this.activeModalImageIndex = 0;
  }

  prevProduct(): void {
    const list = this.filteredProducts;
    if (!this.selectedProduct || list.length <= 1) return;
    const idx = list.findIndex(p => p.id === this.selectedProduct!.id);
    const prevIdx = idx <= 0 ? list.length - 1 : idx - 1;
    this.selectedProduct = list[prevIdx];
    this.activeModalImageIndex = 0;
  }

  nextProduct(): void {
    const list = this.filteredProducts;
    if (!this.selectedProduct || list.length <= 1) return;
    const idx = list.findIndex(p => p.id === this.selectedProduct!.id);
    const nextIdx = idx < 0 || idx >= list.length - 1 ? 0 : idx + 1;
    this.selectedProduct = list[nextIdx];
    this.activeModalImageIndex = 0;
  }

  @HostListener('window:keydown', ['$event'])
  onKeyDown(event: KeyboardEvent): void {
    if (event.key === 'Escape') {
      if (this.activityModalOpen) {
        event.preventDefault();
        this.closeActivityModal();
        return;
      }
      if (this.selectedProduct) {
        event.preventDefault();
        this.closeProductModal();
        return;
      }
    }

    if (!this.selectedProduct || this.activityModalOpen) return;
    if (event.key === 'ArrowLeft') {
      event.preventDefault();
      this.prevProduct();
    } else if (event.key === 'ArrowRight') {
      event.preventDefault();
      this.nextProduct();
    }
  }

  addToCart(product: GeekProduct): void {
    const latest = this.products.find(p => p.id === product.id) ?? product;
    const maxAllowed = this.getMaxAllowedQuantity(latest);
    if (maxAllowed <= 0) return;

    this.checkoutMessage = '';
    const existing = this.cart.find(c => c.product.id === latest.id);
    if (existing) {
      if (existing.quantity < maxAllowed) {
        existing.quantity++;
      } else {
        this.statusError = true;
        this.statusLog = `Límite alcanzado para "${latest.name}" (máx. ${maxAllowed} por compra).`;
        this.cdr.detectChanges();
      }
    } else {
      this.cart.push({ product: latest, quantity: 1 });
    }
  }

  decrementCartItem(item: CartItem): void {
    if (item.quantity > 1) {
      item.quantity--;
    } else {
      this.removeFromCart(item.product.id);
    }
  }

  removeFromCart(productId?: string): void {
    this.cart = this.cart.filter(c => c.product.id !== productId);
  }

  async checkout(): Promise<void> {
    if (!this.cart.length || this.isCheckingOut) return;
    this.isCheckingOut = true;
    this.checkoutMessage = '';
    this.statusError = false;
    this.cdr.detectChanges();

    try {
      const order = await this.productService.processCheckout(this.cart);
      await this.refreshCatalog(false);
      this.ngZone.run(() => {
        this.cart = [];
        this.checkoutMessage = `Compra registrada (${order.total.toFixed(2)} €) y stock actualizado.`;
        this.statusLog = 'Pedido completado, stock descontado y venta guardada en Firestore.';
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'No se pudo completar la compra.';
      this.ngZone.run(() => {
        this.statusError = true;
        this.statusLog = msg;
      });
    } finally {
      this.ngZone.run(() => {
        this.isCheckingOut = false;
        this.cdr.detectChanges();
      });
    }
  }

  async saveProduct(): Promise<void> {
    if (!this.formModel.name.trim()) return;

    this.isSaving = true;
    this.statusError = false;
    this.statusLog = '';
    this.cdr.detectChanges();

    const wasEditing = Boolean(this.editingProductId);
    const payload: GeekProduct = {
      ...this.formModel,
      categories: this.formModel.categories.length
        ? [...this.formModel.categories]
        : ['Coleccionables'],
      imageUrls: [...this.imageSlots]
    };

    try {
      if (this.editingProductId) {
        await this.productService.updateProduct(this.editingProductId, payload);
      } else {
        await this.productService.addProduct(payload);
      }

      await this.refreshCatalog(false);
      this.resetForm();
      this.statusError = false;
      this.statusLog = wasEditing
        ? 'Producto actualizado correctamente en Firestore.'
        : 'Producto añadido correctamente.';
    } catch {
      this.statusError = true;
      this.statusLog = 'Error al guardar en Firestore. Revisa la consola o las reglas de la base de datos.';
    } finally {
      this.ngZone.run(() => {
        this.isSaving = false;
        this.cdr.detectChanges();
      });
    }
  }

  startEdit(product: GeekProduct): void {
    this.devModeEnabled = true;
    this.editingProductId = product.id ?? null;
    this.formModel = {
      ...product,
      maxPerOrder: product.maxPerOrder ?? 0,
      categories: [...product.categories]
    };
    this.imageSlots = [
      product.imageUrls[0] ?? '',
      product.imageUrls[1] ?? '',
      product.imageUrls[2] ?? '',
      product.imageUrls[3] ?? ''
    ];
    this.statusLog = `Editando "${product.name}"...`;
    this.statusError = false;
    this.cdr.detectChanges();

    setTimeout(() => {
      this.devPanelRef?.nativeElement.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 0);
  }

  async deleteProduct(product: GeekProduct): Promise<void> {
    if (!product.id) return;
    this.statusError = false;
    this.cdr.detectChanges();
    try {
      await this.productService.deleteProduct(product);
      await this.refreshCatalog(false);
      this.statusLog = `Producto "${product.name}" eliminado correctamente.`;
    } catch {
      this.statusError = true;
      this.statusLog = 'No se pudo eliminar el producto en Firestore.';
    } finally {
      this.ngZone.run(() => {
        this.cdr.detectChanges();
      });
    }
  }

  async loadSampleProducts(): Promise<void> {
    this.isSaving = true;
    this.statusError = false;
    this.cdr.detectChanges();
    try {
      await this.productService.seedInitialProducts();
      await this.refreshCatalog(false);
      this.statusLog = 'Productos de ejemplo añadidos correctamente.';
    } catch {
      this.statusError = true;
      this.statusLog = 'Error al cargar los productos de ejemplo.';
    } finally {
      this.ngZone.run(() => {
        this.isSaving = false;
        this.cdr.detectChanges();
      });
    }
  }

  async refreshCatalog(showFeedback = true): Promise<void> {
    this.isRefreshing = true;
    this.cdr.detectChanges();
    try {
      const [freshItems] = await Promise.all([
        this.productService.fetchProductsOnce(),
        this.productService.fetchOrdersOnce(),
        this.productService.fetchAuditLogsOnce()
      ]);
      this.ngZone.run(() => {
        this.products = freshItems;
        if (showFeedback) {
          this.statusError = false;
          this.statusLog = 'Catálogo, ventas y logs sincronizados con Firestore.';
        }
      });
    } catch {
      this.ngZone.run(() => {
        if (showFeedback) {
          this.statusError = true;
          this.statusLog = 'No se pudo refrescar desde Firestore.';
        }
      });
    } finally {
      this.ngZone.run(() => {
        this.isRefreshing = false;
        this.cdr.detectChanges();
      });
    }
  }

  resetForm(): void {
    this.editingProductId = null;
    this.formModel = this.createEmptyProduct();
    this.imageSlots = ['', '', '', ''];
  }

  private createEmptyProduct(): GeekProduct {
    return {
      name: '',
      franchise: '',
      categories: ['Figuras'],
      price: 19.99,
      stock: 5,
      maxPerOrder: 2,
      soldCount: 0,
      imageUrls: [],
      description: '',
      featured: false
    };
  }
}