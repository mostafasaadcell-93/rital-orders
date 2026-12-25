export type Role = 'owner' | 'supervisor' | 'employee' | 'worker' | 'accountant' | 'delivery'; // delivery = 🚚 delivery supervisor
// the supervisor (the owner's assistant) uses the app exactly like the owner
export const ownerLike = (r?: string | null) => r === 'owner' || r === 'supervisor';
export type OrderStatus = 'pending' | 'in_stock' | 'delivered';

export type Profile = {
  id: string;
  full_name: string;
  username: string | null;
  role: Role;
  active: boolean;
  branch_id: string | null; // employees only: the one branch they work in
  removed_at?: string | null; // removed from the team: no login any more, name kept on old orders
};

export type Branch = {
  id: string;
  name: string;
  brand: string;
  short: string;
  phone: string | null;
  sort: number;
};

export type OrderItem = {
  id: string;
  order_id: string;
  position: number;
  name: string;
  code: string | null;
  color: string | null;
  dimensions: string | null;
  custom_notes: string | null;
  qty: number;
  photos: string[];
  factory_id: string | null; // where this product comes from
  received_at: string | null; // the worker switched it ON (arrived from the factory)
  issue: string | null; // problem the worker reported
  issue_at: string | null;
  factory?: { name: string; name_ar: string | null } | null;
  issuer?: { full_name: string } | null;
};

export type Order = {
  id: string;
  order_no: string | null;
  branch_id: string;
  client_name: string;
  title: string;
  notes: string | null;
  delivery_date: string | null; // 🚚 client delivery date
  factory_date?: string | null; // 🏭 factory delivery date (0027)
  status: OrderStatus;
  taken_by: string | null;
  taken_at: string | null;
  received_at: string | null;
  delivered_at: string | null;
  created_at: string;
  updated_at: string;
  items?: OrderItem[];
  taker?: { full_name: string } | null;
  seller?: { full_name: string } | null; // who created the order (shown on the factory PDF)
  branch?: Pick<Branch, 'name' | 'phone' | 'brand'> | null;
  driver_id?: string | null;
  driver_set_at?: string | null;
  driver?: { id: string; name: string; phone: string | null } | null;
};

// owner-only data (prices + client contact)
export type OrderPrivate = {
  order_id: string;
  client_phone: string | null;
  client_phone2?: string | null; // 📞 second number, optional (0031)
  client_address: string | null;
  owner_notes: string | null;
  total?: number | null; // ONE price for all the products (0024)
  item_prices: Record<string, number>; // old orders only: price per product
  discount: number;
  delivery_fee: number;
  deposit: number;
  payment_method: string | null;
  currency: string;
  deposit_reviewed_at?: string | null; // ✓ checked by the accountant
};

export type OrderEvent = {
  id: number;
  kind: string;
  at: string;
  order_id?: string;
  by_user?: string | null;
  prev_taker?: string | null;
  item_id?: string | null;
  note?: string | null;
  who?: { full_name: string } | null;
  item?: { name: string } | null;
};

// payments after the deposit (owner only)
export type OrderPayment = {
  id: number;
  order_id: string;
  amount: number;
  method: string | null;
  note: string | null;
  paid_at: string;
  reviewed_at?: string | null; // ✓ checked by the accountant
  who?: { full_name: string } | null; // who recorded it
};

// one line of the owner's Activity page
export type ActivityItem = OrderEvent & {
  order: { id: string; order_no: string | null; client_name: string; branch_id: string; branch: { name: string } | null } | null;
};

// ---------- the form the owner fills (also what the offline outbox stores) ----------
export type PhotoRef = { path?: string; localUri?: string }; // path = uploaded, localUri = waiting

export type DraftItem = {
  id: string;
  name: string;
  code: string;
  color: string;
  dimensions: string;
  custom_notes: string;
  qty: string;
  unit_price?: string; // old drafts only (no price per product anymore)
  factory_id: string; // '' = not chosen yet (required before saving)
  photos: PhotoRef[];
};

export type DraftOrder = {
  id: string;
  isNew: boolean;
  branch_id: string;
  client_name: string;
  client_phone: string;
  client_phone2?: string;
  client_address: string;
  title: string;
  notes: string;
  owner_notes: string;
  delivery_date: string; // 🚚 client delivery date: YYYY-MM-DD, '' or what's half typed
  factory_date?: string; // 🏭 factory delivery date: same
  payment_method: string;
  total?: string; // the price of all the products together
  discount: string;
  delivery_fee: string;
  deposit: string;
  items: DraftItem[];
  removedPhotos: string[]; // storage paths to delete after sync
};

// ---------- factories ----------
// what an employee may change on an order (0016). Owner / supervisor: always 'all'.
export type EditLevel = 'all' | 'details' | 'money' | 'none'; // money = 💰 price access only (0030)
export type EditState = {
  level: EditLevel;
  mine: boolean; // he created it
  creator: string | null;
  details_until: string; // created + 30 minutes
  grant_until: string | null; // (before 0030) access given: everything open until then
  granted_by: string | null;
  pending_at: string | null; // asked, waiting for the owner
  refused_at: string | null;
  // 0030: the two permissions, each on its own
  order_until?: string | null; // ✏️ order details open until
  order_by?: string | null;
  order_pending_at?: string | null;
  order_refused_at?: string | null;
  price_until?: string | null; // 💰 prices open until
  price_by?: string | null;
  price_pending_at?: string | null;
  price_refused_at?: string | null;
  now: string; // the server's clock (the phone's clock can be wrong)
};
export type AccessKind = 'all' | 'order' | 'price' | 'branch'; // 🔀 branch = move the order (0035)
export type AccessRequest = {
  id: number;
  kind?: AccessKind; // ✏️ order or 💰 price (0030); 'all' = asked before
  order_id: string;
  requested_at: string;
  who?: { full_name: string } | null;
  order?: { id: string; order_no: string | null; client_name: string; branch_id: string } | null;
  from_branch?: string | null; // 🔀 move requests
  to_branch?: string | null;
};

// a private report to the owner: the accountant's (general) or the worker's (about a driver)
export type StaffReport = {
  id: number;
  body: string;
  created_at: string;
  seen_at: string | null;
  by_user: string;
  driver_id?: string | null;
  order_id?: string | null;
  who?: { full_name: string } | null;
  driver?: { name: string } | null;
  order?: { id: string; order_no: string | null } | null;
};

export type Driver = { id: string; name: string; phone: string | null; active: boolean; created_at: string };

export type Factory = { id: string; name: string; name_ar: string | null; phone: string | null; sort: number; active: boolean };

// "Mohamad Assaf · محمد عساف"
export const factoryLabel = (f: { name: string; name_ar?: string | null }) => (f.name_ar ? `${f.name} · ${f.name_ar}` : f.name);

export type FactorySend = {
  id: string;
  order_id: string;
  factory_id: string;
  item_ids: string[];
  created_at: string;
  factory?: { name: string; name_ar: string | null } | null;
  who?: { full_name: string } | null;
  order?: {
    id: string;
    order_no: string | null;
    client_name: string;
    branch_id: string;
    branch: { name: string } | null;
    items: { id: string; name: string }[];
  } | null;
};

// 📥 Warehouse arrivals (0018): goods from a factory to the warehouse, no client order, no prices
export type StockArrivalItem = {
  id: string;
  name: string;
  qty: number;
  color: string | null;
  dimensions: string | null;
  notes: string | null;
  photos: string[];
  position: number;
  moves?: StockMove[];
};
// ➡️ one "Send out" of a warehouse product (0028): to a showroom, or to a client order
export type StockMove = {
  id: number;
  qty: number;
  kind: 'showroom' | 'client' | 'gallery';
  to_branch: string | null;
  to_place?: string | null; // 🖼️ gallery key when kind = 'gallery' (0032)
  to_order: string | null;
  order_no: string | null;
  client_name: string | null;
  added: boolean;
  note: string | null;
  at: string;
  undone_at: string | null;
  who?: { full_name: string } | null;
  undoer?: { full_name: string } | null;
  driver?: { name: string } | null; // 🚚 who carried it
  branch?: { name: string } | null;
};
// 🟡 a product still waiting in the warehouse
export type AvailableItem = {
  item_id: string;
  arrival_id: string;
  name: string;
  qty: number;
  left_qty: number;
  color: string | null;
  dimensions: string | null;
  photos: string[];
  arrival_no: string;
  factory_id: string | null;
  received_at: string;
  paid_by: PaidBy | null;
};
// 💳 who paid for warehouse stock (0029): a label only
export type PaidBy = 'damour' | 'aramoun_zaatar';
// an open order to send a warehouse product to
export type SendTarget = {
  id: string;
  order_no: string | null;
  client_name: string;
  title: string;
  branch_id: string;
  status: OrderStatus;
  items: { id: string; name: string; qty: number; received_at: string | null; position: number }[];
};
export type StockArrival = {
  id: string;
  arrival_no: string;
  factory_id: string | null;
  branch_id: string | null; // old arrivals only (0019); since 0028 products go out with ➡️ Send out
  paid_by?: PaidBy | null; // 💳 who paid (0029)
  notes: string | null;
  received_at: string;
  edited_at: string | null;
  factory?: { name: string; name_ar: string | null } | null;
  branch?: { name: string } | null;
  who?: { full_name: string } | null;
  editor?: { full_name: string } | null;
  items?: StockArrivalItem[];
};
// the form: photos are either already uploaded (path) or still on the phone (localUri)
export type ArrivalDraftItem = {
  key: string;
  id: string | null;
  name: string;
  qty: string;
  color: string;
  dimensions: string;
  notes: string;
  photos: { path?: string; localUri?: string }[];
};
