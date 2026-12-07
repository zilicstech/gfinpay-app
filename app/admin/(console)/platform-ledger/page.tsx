"use client";

import { useCallback, useEffect, useState } from "react";
import { api } from "@/lib/api-client";
import { inr } from "@/lib/format";
import { useSession } from "@/stores/session.store";
import { EmptyState, PageHeader, StatCard } from "@/components/ui/primitives";
import { DateRangePicker } from "@/features/admin/DateRangePicker";
import { Flash, useFlash } from "@/features/admin/AdminChrome";
import type { PlatformLedgerEntry } from "@/features/admin/types";

type Totals = { income: number; payouts: number; net: number };
type ServiceRow = Totals & { txn_type: string };
type DayRow = Totals & { entry_date: string };

type Pnl = {
  from: string;
  to: string;
  totals: Totals;
  byService: ServiceRow[];
  byDay: DayRow[];
};

type Listing = {
  page: number;
  pageSize: number;
  total: number;
  rows: PlatformLedgerEntry[];
};

function isoDate(d: Date) {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

export default function PlatformLedgerPage() {
  const token = useSession((s) => s.token);
  const flash = useFlash();
  const [from, setFrom] = useState(() => isoDate(new Date()));
  const [to, setTo] = useState(() => isoDate(new Date()));
  const [txnType, setTxnType] = useState("");
  const [counterpartyType, setCounterpartyType] = useState("");
  const [entryKind, setEntryKind] = useState("");
  const [page, setPage] = useState(1);
  const [pnl, setPnl] = useState<Pnl | null>(null);
  const [listing, setListing] = useState<Listing | null>(null);
  const [loading, setLoading] = useState(false);

  const load = useCallback(async () => {
    if (!token || !from || !to) return;
    setLoading(true);
    try {
      const summary = new URLSearchParams({ from, to });
      const rows = new URLSearchParams({ from, to, page: String(page) });
      if (txnType) rows.set("txnType", txnType);
      if (counterpartyType) rows.set("counterpartyType", counterpartyType);
      if (entryKind) rows.set("entryKind", entryKind);
      const [profit, ledger] = await Promise.all([
        api<Pnl>(`/api/v1/admin/reports/pnl?${summary}`, { token }),
        api<Listing>(`/api/v1/admin/platform-ledger?${rows}`, { token }),
      ]);
      setPnl(profit);
      setListing(ledger);
      flash.clear();
    } catch (err) {
      flash.fail(err, "Could not load the platform ledger");
    } finally {
      setLoading(false);
    }
  }, [token, from, to, txnType, counterpartyType, entryKind, page]);

  useEffect(() => {
    load();
  }, [load]);

  const pages = listing ? Math.max(1, Math.ceil(listing.total / listing.pageSize)) : 1;

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Finance"
        title="Platform ledger"
        description="Every credit into the platform and every debit out of it. Profit is credits minus debits."
      />
      <div className="flex flex-wrap items-end gap-3">
        <DateRangePicker from={from} to={to} onChange={(nextFrom, nextTo) => { setFrom(nextFrom); setTo(nextTo); setPage(1); }} />
        <label className="text-xs font-bold text-slate-600">
          Service
          <input className="field mt-1 block" value={txnType} onChange={(e) => { setTxnType(e.target.value.toUpperCase()); setPage(1); }} placeholder="DMT" />
        </label>
        <label className="text-xs font-bold text-slate-600">
          Counterparty
          <select className="field mt-1 block" value={counterpartyType} onChange={(e) => { setCounterpartyType(e.target.value); setPage(1); }}>
            <option value="">All</option>
            {["BANK", "CUSTOMER", "RETAILER", "DISTRIBUTOR", "HUB", "ADMIN"].map((value) => (
              <option key={value} value={value}>{value}</option>
            ))}
          </select>
        </label>
        <label className="text-xs font-bold text-slate-600">
          Kind
          <select className="field mt-1 block" value={entryKind} onChange={(e) => { setEntryKind(e.target.value); setPage(1); }}>
            <option value="">All</option>
            {["PRINCIPAL", "COMMISSION", "SETTLEMENT", "TOPUP", "ADJUSTMENT", "REVERSAL"].map((value) => (
              <option key={value} value={value}>{value}</option>
            ))}
          </select>
        </label>
      </div>
      <Flash message={flash.message} error={flash.error} />
      <div className="grid gap-4 sm:grid-cols-3">
        <StatCard label="Income" value={inr(pnl?.totals.income ?? 0)} hint="Credits into the platform" />
        <StatCard label="Payouts" value={inr(pnl?.totals.payouts ?? 0)} hint="Debits out of the platform" />
        <StatCard label="Net margin" value={inr(pnl?.totals.net ?? 0)} hint="Income minus payouts" />
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        <SummaryTable title="By service" rows={(pnl?.byService ?? []).map((row) => ({ key: row.txn_type, ...row }))} />
        <SummaryTable title="By day" rows={(pnl?.byDay ?? []).map((row) => ({ key: String(row.entry_date), ...row }))} />
      </div>
      <div className="overflow-x-auto rounded-2xl border border-slate-200/80 bg-white">
        {loading ? (
          <div className="p-6 text-sm text-slate-500">Loading ledger…</div>
        ) : !listing || listing.rows.length === 0 ? (
          <EmptyState title="No ledger entries" body="Transactions settled in this date range will appear here." />
        ) : (
          <table className="w-full text-left text-sm">
            <thead className="bg-slate-50 text-[11px] font-bold uppercase tracking-wider text-slate-500">
              <tr>
                <th className="px-4 py-3">When</th>
                <th className="px-4 py-3">Service</th>
                <th className="px-4 py-3">Kind</th>
                <th className="px-4 py-3">Direction</th>
                <th className="px-4 py-3">Amount</th>
                <th className="px-4 py-3">Counterparty</th>
                <th className="px-4 py-3">Narration</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {listing.rows.map((row) => (
                <tr key={row.id}>
                  <td className="px-4 py-3 text-xs text-slate-600">{row.entry_date}</td>
                  <td className="px-4 py-3 font-mono text-xs">{row.txn_type}</td>
                  <td className="px-4 py-3 text-xs">{row.entry_kind}</td>
                  <td className="px-4 py-3 text-xs font-bold">{row.direction}</td>
                  <td className="px-4 py-3 text-xs font-semibold">{inr(row.amount)}</td>
                  <td className="px-4 py-3 text-xs">
                    {row.counterparty_type}
                    {row.counterparty_ref ? ` · ${row.counterparty_ref}` : ""}
                    {row.retailer_name ? ` · ${row.retailer_name}` : ""}
                  </td>
                  <td className="px-4 py-3 text-xs text-slate-600">{row.narration}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
      {listing && listing.total > listing.pageSize && (
        <div className="flex items-center justify-end gap-2 text-xs">
          <button type="button" className="btn-secondary" disabled={page <= 1} onClick={() => setPage((n) => Math.max(1, n - 1))}>Previous</button>
          <span className="font-semibold text-slate-600">Page {page} of {pages}</span>
          <button type="button" className="btn-secondary" disabled={page >= pages} onClick={() => setPage((n) => n + 1)}>Next</button>
        </div>
      )}
    </div>
  );
}

function SummaryTable({ title, rows }: { title: string; rows: Array<Totals & { key: string }> }) {
  return (
    <div className="rounded-2xl border border-slate-200/80 bg-white p-4">
      <h2 className="font-display text-sm font-bold text-navy-950">{title}</h2>
      {rows.length === 0 ? (
        <p className="mt-3 text-xs text-slate-500">Nothing in this range.</p>
      ) : (
        <table className="mt-3 w-full text-left text-xs">
          <thead className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
            <tr>
              <th className="py-2">Name</th>
              <th className="py-2">Income</th>
              <th className="py-2">Payouts</th>
              <th className="py-2">Net</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.key} className="border-t border-slate-100">
                <td className="py-2 font-semibold text-navy-950">{row.key}</td>
                <td className="py-2">{inr(row.income)}</td>
                <td className="py-2">{inr(row.payouts)}</td>
                <td className="py-2 font-bold">{inr(row.net)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}
