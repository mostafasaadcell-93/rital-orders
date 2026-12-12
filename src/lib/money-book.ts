// The accountant's book: every order's money in all 3 branches (look only) + ✓ reviewed ticks.
import { File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import { Platform } from 'react-native';
import { t } from './i18n';
import { fetchAllRows } from './api';
import { supabase } from './supabase';

export type BookOrder = {
  id: string;
  order_no: string | null;
  branch_id: string;
  branchName: string;
  client_name: string;
  title: string;
  status: 'pending' | 'in_stock' | 'delivered';
  created_at: string;
  total: number;
  paid: number;
  balance: number;
};

// one money line: the deposit taken when the order was created, or a later payment
export type BookRow = {
  key: string;
  kind: 'deposit' | 'payment';
  paymentId: number | null;
  order: BookOrder;
  amount: number;
  method: string | null;
  note: string | null;
  at: string;
  by: string | null; // who recorded it
  reviewedAt: string | null;
  reviewer: string | null;
};

type Prof = { full_name: string } | null;
const name = (p: Prof | Prof[] | undefined) => (Array.isArray(p) ? p[0]?.full_name : p?.full_name) ?? null;

export async function fetchMoneyBook(): Promise<{ orders: BookOrder[]; rows: BookRow[] }> {
  // every row, page by page (Supabase stops at 1000 per request): the totals are never missing anything
  const [oRows, pvRows, payRows] = await Promise.all([
    fetchAllRows((a, b) =>
      supabase
        .from('orders')
        .select(
          'id, order_no, branch_id, client_name, title, status, created_at, branch:branches(name), items:order_items(id, qty), creator:profiles!orders_created_by_fkey(full_name)',
        )
        .order('created_at', { ascending: false })
        .order('id')
        .range(a, b),
    ),
    fetchAllRows((a, b) =>
      supabase
        .from('order_private')
        .select('order_id, item_prices, discount, delivery_fee, deposit, payment_method, deposit_reviewed_at, reviewer:profiles!order_private_deposit_reviewed_by_fkey(full_name)')
        .order('order_id')
        .range(a, b),
    ),
    fetchAllRows((a, b) =>
      supabase
        .from('order_payments')
        .select(
          'id, order_id, amount, method, note, paid_at, reviewed_at, by:profiles!order_payments_by_user_fkey(full_name), reviewer:profiles!order_payments_reviewed_by_fkey(full_name)',
        )
        .order('paid_at', { ascending: false })
        .order('id')
        .range(a, b),
    ),
  ]);
  const o = { data: oRows }, pv = { data: pvRows }, pay = { data: payRows };

  type PrivRow = {
    order_id: string;
    item_prices: Record<string, number> | null;
    discount: number;
    delivery_fee: number;
    deposit: number;
    payment_method: string | null;
    deposit_reviewed_at: string | null;
    reviewer: Prof;
  };
  type PayRow = { id: number; order_id: string; amount: number; method: string | null; note: string | null; paid_at: string; reviewed_at: string | null; by: Prof; reviewer: Prof };
  type OrdRow = {
    id: string;
    order_no: string | null;
    branch_id: string;
    client_name: string;
    title: string;
    status: BookOrder['status'];
    created_at: string;
    branch: { name: string } | null;
    items: { id: string; qty: number }[] | null;
    creator: Prof;
  };

  const privs = new Map((pv.data as unknown as PrivRow[]).map((p) => [p.order_id, p]));
  const pays = (pay.data as unknown as PayRow[]).map((p) => ({ ...p, amount: Number(p.amount) }));
  const paidExtra: Record<string, number> = {};
  for (const p of pays) paidExtra[p.order_id] = (paidExtra[p.order_id] ?? 0) + p.amount;

  const orders: BookOrder[] = [];
  const rows: BookRow[] = [];
  const byId = new Map<string, BookOrder>();
  for (const r of o.data as unknown as OrdRow[]) {
    const p = privs.get(r.id);
    const prices = p?.item_prices ?? {};
    const subtotal = (r.items ?? []).reduce((s, it) => s + it.qty * Number(prices[it.id] ?? 0), 0);
    const total = subtotal - Number(p?.discount ?? 0) + Number(p?.delivery_fee ?? 0);
    const deposit = Number(p?.deposit ?? 0);
    const paid = deposit + (paidExtra[r.id] ?? 0);
    const bo: BookOrder = {
      id: r.id,
      order_no: r.order_no,
      branch_id: r.branch_id,
      branchName: r.branch?.name ?? r.branch_id,
      client_name: r.client_name,
      title: r.title,
      status: r.status,
      created_at: r.created_at,
      total: Math.round(total * 100) / 100,
      paid: Math.round(paid * 100) / 100,
      balance: Math.round((total - paid) * 100) / 100,
    };
    orders.push(bo);
    byId.set(r.id, bo);
    if (deposit > 0)
      rows.push({
        key: `d-${r.id}`,
        kind: 'deposit',
        paymentId: null,
        order: bo,
        amount: deposit,
        method: p?.payment_method ?? null,
        note: null,
        at: r.created_at,
        by: name(r.creator),
        reviewedAt: p?.deposit_reviewed_at ?? null,
        reviewer: name(p?.reviewer),
      });
  }
  for (const p of pays) {
    const bo = byId.get(p.order_id);
    if (!bo) continue;
    rows.push({
      key: `p-${p.id}`,
      kind: 'payment',
      paymentId: p.id,
      order: bo,
      amount: p.amount,
      method: p.method,
      note: p.note,
      at: p.paid_at,
      by: name(p.by),
      reviewedAt: p.reviewed_at,
      reviewer: name(p.reviewer),
    });
  }
  rows.sort((a, b) => b.at.localeCompare(a.at));
  return { orders, rows };
}

export async function setReviewed(row: BookRow, on: boolean) {
  const { error } =
    row.kind === 'deposit'
      ? await supabase.rpc('set_deposit_reviewed', { p_order: row.order.id, p_on: on })
      : await supabase.rpc('set_payment_reviewed', { p_payment: row.paymentId, p_on: on });
  if (error) throw error;
}

// ---------- Excel (CSV that Excel opens, Arabic included) ----------
function csv(rows: (string | number | null)[][]): string {
  const cell = (v: string | number | null) => {
    const s = v == null ? '' : String(v);
    return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return '﻿' + rows.map((r) => r.map(cell).join(',')).join('\r\n');
}

const d10 = (iso: string) => iso.slice(0, 10);

export function paymentsCsv(rows: BookRow[]): string {
  return csv([
    ['Date', 'Order', 'Branch', 'Client', 'Type', 'Method', 'Amount (USD)', 'Recorded by', 'Note', 'Reviewed', 'Reviewed on'],
    ...rows.map((r) => [
      d10(r.at),
      r.order.order_no,
      r.order.branchName,
      r.order.client_name,
      r.kind === 'deposit' ? 'Deposit' : 'Payment',
      r.method ?? '',
      r.amount,
      r.by ?? '',
      r.note ?? '',
      r.reviewedAt ? 'Yes' : 'No',
      r.reviewedAt ? d10(r.reviewedAt) : '',
    ]),
  ]);
}

export function ordersCsv(orders: BookOrder[]): string {
  return csv([
    ['Date', 'Order', 'Branch', 'Client', 'Products', 'Status', 'Total (USD)', 'Paid (USD)', 'Balance (USD)'],
    ...orders.map((o) => [
      d10(o.created_at),
      o.order_no,
      o.branchName,
      o.client_name,
      o.title,
      o.status === 'delivered' ? 'Delivered' : o.status === 'in_stock' ? 'In stock' : 'Pending',
      o.total,
      o.paid,
      o.balance,
    ]),
  ]);
}

// download (web) or share (phone app) a CSV file
export async function saveCsv(fileName: string, text: string) {
  if (Platform.OS === 'web') {
    const blob = new Blob([text], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = fileName;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
    return;
  }
  const f = new File(Paths.cache, fileName);
  if (f.exists) f.delete();
  f.create();
  await Promise.resolve(f.write(text));
  await Sharing.shareAsync(f.uri, { mimeType: 'text/csv', UTI: 'public.comma-separated-values-text', dialogTitle: t('Excel file') });
}
