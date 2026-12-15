// Offline-first saving for the owner's orders.
// "Save" writes the order to the phone instantly. A background sync uploads it
// (photos first, then the order) whenever there is internet. Nothing is lost if
// the wifi cuts in the middle: each finished step is remembered.
import { useEffect, useState } from 'react';
import { deleteLocalPhoto, PhotoMissing, uploadLocalPhoto, BUCKET } from './photos';
import { supabase } from './supabase';
import { num } from './format';
import type { DraftOrder } from './types';
import { titleFromItems } from './drafts';

export type Job = { draft: DraftOrder; orderCreated: boolean; savedAt: string; lastError?: string };

const KEY = 'ro.outbox';
const listeners = new Set<() => void>();

// If the browser's small storage is full (web app + many photos), keep jobs in memory
// so nothing crashes; they still upload while the app is open.
let memoryJobs: Job[] | null = null;

function read(): Job[] {
  if (memoryJobs) return memoryJobs;
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? '[]') as Job[];
  } catch {
    return [];
  }
}
function write(jobs: Job[]) {
  try {
    localStorage.setItem(KEY, JSON.stringify(jobs));
    memoryJobs = null;
  } catch {
    memoryJobs = jobs;
  }
  listeners.forEach((l) => l());
}
function updateJob(id: string, fn: (j: Job) => Job) {
  write(read().map((j) => (j.draft.id === id ? fn(j) : j)));
}

export const outboxJobs = read;
export const outboxJob = (orderId: string) => read().find((j) => j.draft.id === orderId);

export function useOutbox(): Job[] {
  const [jobs, setJobs] = useState<Job[]>(read);
  useEffect(() => {
    const l = () => setJobs(read());
    listeners.add(l);
    return () => {
      listeners.delete(l);
    };
  }, []);
  return jobs;
}

export function saveToOutbox(draft: DraftOrder) {
  const jobs = read();
  const existing = jobs.find((j) => j.draft.id === draft.id);
  const job: Job = {
    draft,
    orderCreated: existing?.orderCreated ?? !draft.isNew,
    savedAt: new Date().toISOString(),
  };
  write(existing ? jobs.map((j) => (j.draft.id === draft.id ? job : j)) : [job, ...jobs]);
  void syncOutbox();
}

export function discardFromOutbox(orderId: string) {
  const job = outboxJob(orderId);
  job?.draft.items.forEach((it) => it.photos.forEach((p) => p.localUri && !p.path && deleteLocalPhoto(p.localUri)));
  write(read().filter((j) => j.draft.id !== orderId));
}

let running: Promise<void> | null = null;
export function syncOutbox(): Promise<void> {
  if (!running) running = runSync().finally(() => (running = null));
  return running;
}

// "no internet" kind of error (vs. a real problem like a permission refused)
export function isNetworkMessage(msg: string | undefined): boolean {
  return !msg || /fetch|network|load failed|timed? ?out|offline|connection|aborted/i.test(msg);
}

async function runSync() {
  for (const job of read()) {
    try {
      await syncOne(job.draft.id);
      write(read().filter((j) => j.draft.id !== job.draft.id));
    } catch (e) {
      const msg = (e as Error)?.message ?? String(e);
      updateJob(job.draft.id, (j) => ({ ...j, lastError: msg }));
      // offline: stop and try again later. Any other problem: don't let this order block the others.
      if (isNetworkMessage(msg)) break;
    }
  }
}

async function syncOne(orderId: string) {
  // 1) photos, one by one (progress saved after each)
  let job = outboxJob(orderId);
  if (!job) return;
  for (const item of job.draft.items) {
    for (let i = 0; i < item.photos.length; i++) {
      const p = item.photos[i];
      if (p.path || !p.localUri) continue;
      let path: string;
      try {
        path = await uploadLocalPhoto(p.localUri, orderId);
      } catch (e) {
        if (!(e instanceof PhotoMissing)) throw e;
        // this photo is gone from the phone: drop it so the order itself still uploads
        updateJob(orderId, (j) => ({
          ...j,
          draft: {
            ...j.draft,
            items: j.draft.items.map((it) => (it.id !== item.id ? it : { ...it, photos: it.photos.filter((_, k) => k !== i) })),
          },
        }));
        return syncOne(orderId); // start again with the updated list
      }
      updateJob(orderId, (j) => ({
        ...j,
        draft: {
          ...j.draft,
          items: j.draft.items.map((it) =>
            it.id !== item.id ? it : { ...it, photos: it.photos.map((ph, k) => (k === i ? { path } : ph)) },
          ),
        },
      }));
      deleteLocalPhoto(p.localUri);
    }
  }
  job = outboxJob(orderId)!;
  const d = job.draft;

  // 2) the order itself (no prices here: workers can read this table)
  const orderRow = {
    branch_id: d.branch_id,
    client_name: d.client_name.trim(),
    title: titleFromItems(d.items),
    notes: d.notes.trim() || null,
    delivery_date: d.delivery_date || null,
    factory_date: d.factory_date || null,
  };
  if (!job.orderCreated) {
    const { error } = await supabase.from('orders').insert({ id: d.id, ...orderRow });
    if (error && error.code !== '23505') throw error; // 23505 = already inserted on an earlier try
    updateJob(orderId, (j) => ({ ...j, orderCreated: true }));
  } else {
    const { error } = await supabase.from('orders').update(orderRow).eq('id', d.id);
    if (error) throw error;
  }

  // 3) items: upsert the current ones, delete removed ones
  const items = d.items.map((it, position) => ({
    id: it.id,
    order_id: d.id,
    position,
    name: it.name.trim(),
    code: it.code.trim() || null,
    color: it.color.trim() || null,
    dimensions: it.dimensions.trim() || null,
    custom_notes: it.custom_notes.trim() || null,
    qty: Math.max(1, Math.round(num(it.qty)) || 1),
    factory_id: it.factory_id || null,
    photos: it.photos.map((p) => p.path).filter((p): p is string => !!p),
  }));
  if (items.length) {
    const { error } = await supabase.from('order_items').upsert(items);
    if (error) throw error;
  }
  const keep = items.map((i) => i.id);
  let del = supabase.from('order_items').delete().eq('order_id', d.id);
  if (keep.length) del = del.not('id', 'in', `(${keep.join(',')})`);
  const { error: delErr } = await del;
  if (delErr) throw delErr;

  // 4) owner-only: prices + client contact
  const { error: privErr } = await supabase.from('order_private').upsert({
    order_id: d.id,
    client_phone: d.client_phone.trim() || null,
    client_phone2: (d.client_phone2 ?? '').trim() || null,
    client_address: d.client_address.trim() || null,
    owner_notes: d.owner_notes.trim() || null,
    total: num(d.total ?? ''), // ONE price for all the products
    discount: num(d.discount),
    delivery_fee: num(d.delivery_fee),
    deposit: num(d.deposit),
    payment_method: d.payment_method.trim() || null,
    currency: 'USD',
  });
  if (privErr) throw privErr;

  // 5) clean up photos the owner removed (best effort)
  if (d.removedPhotos.length) await supabase.storage.from(BUCKET).remove(d.removedPhotos);
}
