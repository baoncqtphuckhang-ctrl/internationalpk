'use client';

import React, { useState, useMemo } from 'react';
import { Copy, Printer, Download, CalendarDays, ChevronDown } from 'lucide-react';
import { formatCurrency, EXPENSE_CATEGORIES, toMonthKey } from '@/lib/utils';

// Các mã không liên quan chi phí công trình (giống Báo Cáo Lợi Nhuận)
const EXCLUDED_CODES = ['811', '131'];
const COST_CATEGORIES = EXPENSE_CATEGORIES.filter(c => !EXCLUDED_CODES.includes(c.code));

// 5 nhóm chi phí: Nhân công - Vật tư - Lương kĩ thuật - Chi phí gửi - Còn lại
const COST_GROUPS = [
    { id: 'labor', name: 'CP nhân công', codes: ['622'] },
    { id: 'material', name: 'CP vật tư', codes: ['621'] },
    { id: 'tech', name: 'CP lương kĩ thuật', codes: ['6427'] },
    { id: 'send', name: 'CP gửi', codes: ['6417.3'] },
    { id: 'other', name: 'CP còn lại', codes: null }, // tất cả mã còn lại
];
const MAIN_CODES = COST_GROUPS.flatMap(g => g.codes || []);

const MUA_HO_TYPE = 'TỔNG THẦU MUA HỘ';
const normCode = (c) => (c ?? '').toString().trim().replace(',', '.');
const formatMonthLabel = (m) => { const [y, mo] = m.split('-'); return `T${Number(mo)}/${y}`; };
const todayVN = () => new Date().toLocaleDateString('vi-VN', { day: '2-digit', month: '2-digit', year: 'numeric' });

export default function RevenueCostReport({ projects = [], transactions = [], incomeMonthEntries = [], handleCopyTable, exportTableToExcel, onProjectDoubleClick }) {
    // null = chưa chọn → mặc định tháng hiện tại (nếu có dữ liệu), '' = tất cả thời gian
    const [monthChoice, setMonthChoice] = useState(null);

    const monthOptions = useMemo(() => {
        const set = new Set();
        transactions.forEach(t => { const m = toMonthKey(t.accounting_date || t.date); if (m) set.add(m); });
        incomeMonthEntries.forEach(e => { if (e.month) set.add(e.month); });
        return [...set].sort().reverse();
    }, [transactions, incomeMonthEntries]);

    const nowKey = (() => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`; })();
    const month = monthChoice === null ? (monthOptions.includes(nowKey) ? nowKey : (monthOptions[0] || '')) : monthChoice;
    const periodLabel = month ? formatMonthLabel(month) : 'Tất cả';

    const rows = useMemo(() => {
        const scopedTx = month ? transactions.filter(t => toMonthKey(t.accounting_date || t.date) === month) : transactions;
        const result = projects.map(p => {
            // Tổng thầu mua hộ: chi phí vật tư không tính, và thực thu chỉ lấy tiền về (không tính tiền khấu trừ vật tư)
            const muaHo = p.project_type === MUA_HO_TYPE;
            const received = Math.round(incomeMonthEntries
                .filter(e => e.project === p.name && (!month || e.month === month))
                .reduce((s, e) => s + (muaHo ? (e.cashReceived || 0) : (e.received || 0)), 0) / 1.08);
            const costs = {};
            COST_GROUPS.forEach(g => { costs[g.id] = 0; });
            scopedTx.forEach(t => {
                if (t.project_name !== p.name) return;
                const code = normCode(t.code);
                if (!COST_CATEGORIES.some(c => c.code === code)) return;
                const amount = (t.debit || 0) - (t.credit || 0);
                const group = COST_GROUPS.find(g => g.codes && g.codes.includes(code)) || COST_GROUPS.find(g => !g.codes);
                if (muaHo && group.id === 'material') return;
                costs[group.id] += amount;
            });
            const totalCost = COST_GROUPS.reduce((s, g) => s + costs[g.id], 0);
            return { project: p.name, settled: p.status === 'Finish', muaHo, received, costs, totalCost, diff: received - totalCost };
        }).filter(r => r.received !== 0 || r.totalCost !== 0);
        return result.sort((a, b) => b.received - a.received);
    }, [projects, transactions, incomeMonthEntries, month]);

    const sumRows = (list) => {
        const t = { received: 0, costs: {}, totalCost: 0, diff: 0 };
        COST_GROUPS.forEach(g => { t.costs[g.id] = 0; });
        list.forEach(r => {
            t.received += r.received; t.totalCost += r.totalCost; t.diff += r.diff;
            COST_GROUPS.forEach(g => { t.costs[g.id] += r.costs[g.id]; });
        });
        return t;
    };
    const totals = useMemo(() => sumRows(rows), [rows]);
    // 2 khu: công trình còn hợp đồng (Doing) và đã quyết toán (Finish – khóa sổ)
    const sections = useMemo(() => ([
        { id: 'active', title: 'CÔNG TRÌNH ĐANG CÒN HỢP ĐỒNG', rows: rows.filter(r => !r.settled) },
        { id: 'settled', title: 'CÔNG TRÌNH ĐÃ QUYẾT TOÁN', rows: rows.filter(r => r.settled) },
    ]), [rows]);

    const num = (v) => (v ? formatCurrency(v) : '-');
    const ratio = (cost, rec) => (rec > 0 ? `${((cost / rec) * 100).toFixed(1)}%` : '-');
    const diffCell = (v) => (v === 0 ? '-' : v > 0 ? formatCurrency(v) : `(${formatCurrency(Math.abs(v))})`);
    const title = `BÁO CÁO THỰC THU – CHI PHÍ CÔNG TRÌNH CẬP NHẬT ĐẾN NGÀY ${todayVN()}`;

    const handlePrint = () => {
        const t = document.getElementById('revenue-cost-table');
        if (!t) return;
        const css = `*{box-sizing:border-box;margin:0;padding:0}body{font-family:Arial,sans-serif;font-size:11px;padding:20px;color:#000}h2{font-size:15px;margin-bottom:4px}p{font-style:italic;margin-bottom:10px}table{border-collapse:collapse;width:100%}th,td{border:1px solid #999;padding:5px 7px;text-align:right}th{background:#1f4e79;color:#fff;text-align:center}td:nth-child(1),td:nth-child(2),tfoot td:first-child{text-align:left}tfoot td{font-weight:bold;background:#dce6f1}.hidden{display:none}.mua-ho-cell{background:#000!important}@page{size:landscape;margin:1cm}`;
        const w = window.open('', '_blank', 'width=1400,height=800');
        w.document.write(`<html><head><title>${title}</title><style>${css}</style></head><body><h2>${title}</h2><p>Đơn vị tính: VND — Thực thu ${periodLabel}</p>${t.outerHTML}</body></html>`);
        w.document.close();
        setTimeout(() => { w.print(); }, 600);
    };

    return (
        <div className="animate-in fade-in duration-500">
            <header className="mb-3 flex flex-wrap justify-end gap-2">
                <div className="relative">
                    <CalendarDays size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-500 pointer-events-none" />
                    <select
                        value={month}
                        onChange={(e) => setMonthChoice(e.target.value)}
                        className="appearance-none pl-9 pr-8 py-2 rounded-lg border border-slate-300 bg-white text-sm font-bold text-slate-700 shadow-sm outline-none cursor-pointer"
                    >
                        <option value="">Tất cả các tháng</option>
                        {monthOptions.map(m => (<option key={m} value={m}>Tháng {Number(m.split('-')[1])}/{m.split('-')[0]}</option>))}
                    </select>
                    <ChevronDown size={14} className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-500 pointer-events-none" />
                </div>
                <button onClick={() => handleCopyTable && handleCopyTable('revenue-cost-table')} className="bg-slate-800 text-white px-4 py-2 rounded-lg font-bold hover:bg-slate-700 transition flex items-center gap-2">
                    <Copy size={16} /> Copy Bảng
                </button>
                <button onClick={handlePrint} className="bg-purple-600 text-white px-4 py-2 rounded-lg font-bold hover:bg-purple-700 transition flex items-center gap-2">
                    <Printer size={16} /> In Bảng
                </button>
                <button onClick={() => exportTableToExcel && exportTableToExcel('revenue-cost-table', 'BaoCaoThucThuChiPhi')} className="bg-green-600 text-white px-4 py-2 rounded-lg font-bold hover:bg-green-700 transition flex items-center gap-2">
                    <Download size={16} /> Xuất Excel
                </button>
            </header>

            <div className="bg-white rounded-2xl shadow-sm border border-slate-200 overflow-hidden p-4">
                <h2 className="text-lg font-black text-slate-900 uppercase">{title}</h2>
                <p className="text-sm italic text-slate-600 mb-3">Đơn vị tính: VND — Thực thu quy về trước VAT (chia 1.08), chi phí theo ngày hạch toán. Ô đen: công trình tổng thầu mua hộ, không tính chi phí vật tư và tiền khấu trừ vật tư</p>
                <div className="overflow-auto custom-scrollbar" style={{ maxHeight: 'calc(100vh - 230px)' }}>
                    <table id="revenue-cost-table" className="w-full text-sm border-collapse">
                        <thead>
                            <tr className="bg-[#1f4e79] text-white text-xs">
                                <th className="p-2 border border-slate-300 w-12 sticky top-0 bg-[#1f4e79] z-10">STT</th>
                                <th className="p-2 border border-slate-300 min-w-[200px] sticky top-0 bg-[#1f4e79] z-10">Công trình</th>
                                <th className="p-2 border border-slate-300 sticky top-0 bg-[#1f4e79] z-10">Thực thu {periodLabel}</th>
                                {COST_GROUPS.map(g => (<th key={g.id} className="p-2 border border-slate-300 sticky top-0 bg-[#1f4e79] z-10">{g.name}</th>))}
                                <th className="p-2 border border-slate-300 sticky top-0 bg-[#1f4e79] z-10">Tổng chi phí</th>
                                <th className="p-2 border border-slate-300 sticky top-0 bg-[#1f4e79] z-10">Chênh lệch (Thu – Chi)</th>
                                <th className="p-2 border border-slate-300 sticky top-0 bg-[#1f4e79] z-10">Tỷ lệ Chi / Thu</th>
                                <th className="hidden"></th>
                            </tr>
                        </thead>
                        <tbody>
                            {rows.length === 0 && (
                                <tr><td colSpan={COST_GROUPS.length + 6} className="p-6 text-center text-slate-400 italic border border-slate-200">Không có dữ liệu trong kỳ này</td></tr>
                            )}
                            {sections.map(sec => {
                                if (sec.rows.length === 0) return null;
                                const st = sumRows(sec.rows);
                                return (
                                    <React.Fragment key={sec.id}>
                                        <tr className={sec.id === 'active' ? 'bg-emerald-100' : 'bg-slate-300'}>
                                            <td colSpan={COST_GROUPS.length + 6} className="p-2 px-3 border border-slate-300 font-black text-slate-800 text-xs uppercase tracking-wide">{sec.title} ({sec.rows.length})</td>
                                            <td className="hidden"></td>
                                        </tr>
                                        {sec.rows.map((r, i) => (
                                            <tr key={r.project} className="hover:bg-blue-50">
                                                <td className="p-2 border border-slate-200 text-center text-slate-600">{i + 1}</td>
                                                <td className="p-2 border border-slate-200 font-semibold text-slate-800 cursor-pointer" title="Nhấp đúp để xem chi tiết công trình" onDoubleClick={() => onProjectDoubleClick && onProjectDoubleClick(r.project)}>{r.project}</td>
                                                <td data-excel-value={r.received || ''} className="p-2 border border-slate-200 text-right font-bold text-green-700">{num(r.received)}</td>
                                                {COST_GROUPS.map(g => (
                                                    r.muaHo && g.id === 'material'
                                                        ? <td key={g.id} data-excel-value="" title="Tổng thầu mua hộ – không tính chi phí vật tư" className="mua-ho-cell p-2 border border-slate-200 bg-black"></td>
                                                        : <td key={g.id} data-excel-value={r.costs[g.id] || ''} className="p-2 border border-slate-200 text-right bg-amber-50/60 text-slate-800">{num(r.costs[g.id])}</td>
                                                ))}
                                                <td data-excel-value={r.totalCost || ''} className="p-2 border border-slate-200 text-right font-bold text-red-600">{num(r.totalCost)}</td>
                                                <td data-excel-value={r.diff || ''} className={`p-2 border border-slate-200 text-right font-bold ${r.diff < 0 ? 'text-red-600' : 'text-slate-800'}`}>{diffCell(r.diff)}</td>
                                                <td className="p-2 border border-slate-200 text-right text-slate-700">{ratio(r.totalCost, r.received)}</td>
                                                <td className="hidden"></td>
                                            </tr>
                                        ))}
                                        <tr className="bg-slate-100 font-bold text-slate-800">
                                            <td className="p-2 border border-slate-300"></td>
                                            <td className="p-2 border border-slate-300 text-xs uppercase">Cộng {sec.id === 'active' ? 'đang còn HĐ' : 'đã quyết toán'}</td>
                                            <td data-excel-value={st.received || ''} className="p-2 border border-slate-300 text-right">{num(st.received)}</td>
                                            {COST_GROUPS.map(g => (<td key={g.id} data-excel-value={st.costs[g.id] || ''} className="p-2 border border-slate-300 text-right">{num(st.costs[g.id])}</td>))}
                                            <td data-excel-value={st.totalCost || ''} className="p-2 border border-slate-300 text-right">{num(st.totalCost)}</td>
                                            <td data-excel-value={st.diff || ''} className={`p-2 border border-slate-300 text-right ${st.diff < 0 ? 'text-red-600' : ''}`}>{diffCell(st.diff)}</td>
                                            <td className="p-2 border border-slate-300 text-right">{ratio(st.totalCost, st.received)}</td>
                                            <td className="hidden"></td>
                                        </tr>
                                    </React.Fragment>
                                );
                            })}
                        </tbody>
                        <tfoot>
                            <tr className="bg-[#dce6f1] font-black text-slate-900">
                                <td className="sticky bottom-0 z-10 bg-[#dce6f1] p-2 border border-slate-300"></td>
                                <td className="sticky bottom-0 z-10 bg-[#dce6f1] p-2 border border-slate-300">TỔNG CỘNG</td>
                                <td data-excel-value={totals.received || ''} className="sticky bottom-0 z-10 bg-[#dce6f1] p-2 border border-slate-300 text-right">{num(totals.received)}</td>
                                {COST_GROUPS.map(g => (<td key={g.id} data-excel-value={totals.costs[g.id] || ''} className="sticky bottom-0 z-10 bg-[#dce6f1] p-2 border border-slate-300 text-right">{num(totals.costs[g.id])}</td>))}
                                <td data-excel-value={totals.totalCost || ''} className="sticky bottom-0 z-10 bg-[#dce6f1] p-2 border border-slate-300 text-right">{num(totals.totalCost)}</td>
                                <td data-excel-value={totals.diff || ''} className={`sticky bottom-0 z-10 bg-[#dce6f1] p-2 border border-slate-300 text-right ${totals.diff < 0 ? 'text-red-600' : ''}`}>{diffCell(totals.diff)}</td>
                                <td className="sticky bottom-0 z-10 bg-[#dce6f1] p-2 border border-slate-300 text-right">{ratio(totals.totalCost, totals.received)}</td>
                                <td className="hidden"></td>
                            </tr>
                        </tfoot>
                    </table>
                </div>
            </div>
        </div>
    );
}
