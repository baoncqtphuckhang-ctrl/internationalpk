'use client';

import React, { useState, useMemo, useEffect } from 'react';
import { Download, Copy, Search, Printer, EyeOff, Eye, Filter, ChevronDown, Wallet, BarChart3, CalendarDays } from 'lucide-react';
import { formatCurrency, parseVietnameseNumber, EXPENSE_CATEGORIES, toMonthKey } from '@/lib/utils';

// Các mã không liên quan đến chi phí công trình, không hiển thị & không cộng vào Tổng chi phí
const EXCLUDED_CODES = ['811', '131'];
const SUMMARY_CATEGORIES = EXPENSE_CATEGORIES.filter(c => !EXCLUDED_CODES.includes(c.code));

// Chế độ gộp: Nhân công - Vật tư - Lương kĩ thuật - Còn lại (tất cả mã khác)
const GROUPED_DEFS = [
    { id: 'G622', name: 'Nhân công', codes: ['622'], label: '622' },
    { id: 'G621', name: 'Vật tư', codes: ['621'], label: '621' },
    { id: 'G6427', name: 'Lương kĩ thuật', codes: ['6427'], label: '6427' },
    { id: 'G6417.3', name: 'Chi phí gửi', codes: ['6417.3'], label: '6417.3' },
];

export default function ExpenseSummary({ projects, projectDetails = {}, transactions = [], dashboardData = [], incomeMonthEntries = [], handleCopyTable, exportTableToExcel, onProjectDoubleClick, handleSaveTransactionValue }) {
    const [filterText, setFilterText] = useState('');
    const [hiddenProjects, setHiddenProjects] = useState([]);
    const [showHiddenList, setShowHiddenList] = useState(false);
    const [isFilterDropdownOpen, setIsFilterDropdownOpen] = useState(false);
    const [selectedFilterProjects, setSelectedFilterProjects] = useState([]);
    const [promptModal, setPromptModal] = useState({ isOpen: false, project: '', value: '', type: '', title: '' });
    // 'cashflow' = Báo cáo dòng tiền, 'production' = Báo cáo sản lượng
    const [reportType, setReportType] = useState('cashflow');
    const isProduction = reportType === 'production';
    // '' = tất cả thời gian, 'YYYY-MM' = lọc theo tháng
    const [monthFilter, setMonthFilter] = useState('');
    const formatMonthLabel = (m) => { const [y, mo] = m.split('-'); return `Tháng ${Number(mo)}/${y}`; };
    const reportTitle = (isProduction ? 'Báo Cáo Sản Lượng' : 'Báo Cáo Dòng Tiền') + (monthFilter ? ' ' + formatMonthLabel(monthFilter) : '');
    // Nhóm dòng thông tin hợp đồng ở đầu bảng: thu gọn cả nhóm (dropdown) hoặc ẩn từng dòng
    const [topOpen, setTopOpen] = useState(true);
    const [hiddenTopRows, setHiddenTopRows] = useState([]);
    useEffect(() => {
        try {
            const o = localStorage.getItem('expense_top_open');
            if (o !== null) setTopOpen(o === '1');
            const h = JSON.parse(localStorage.getItem('expense_hidden_top_rows') || '[]');
            if (Array.isArray(h)) setHiddenTopRows(h);
        } catch (e) {}
    }, []);
    const toggleTopOpen = () => setTopOpen(prev => { const n = !prev; try { localStorage.setItem('expense_top_open', n ? '1' : '0'); } catch (e) {} return n; });
    const toggleTopRow = (key) => setHiddenTopRows(prev => {
        const n = prev.includes(key) ? prev.filter(k => k !== key) : [...prev, key];
        try { localStorage.setItem('expense_hidden_top_rows', JSON.stringify(n)); } catch (e) {}
        return n;
    });
    const TOP_ROWS = [
        { key: 'contract', label: 'Giá trị HĐ', color: 'text-sky-700', getValue: (p) => { const r = dashboardData.find(i => i.project === p); return r ? Math.round((r.totalContractAndPlhd || 0) / 1.08) : 0; } },
        { key: 'advance', label: 'Tạm ứng', color: 'text-amber-600', getValue: (p) => { const r = dashboardData.find(i => i.project === p); return r ? (r.advanceValue || 0) : 0; } },
    ];
    const [costOpen, setCostOpen] = useState(true);
    useEffect(() => {
        try { const c = localStorage.getItem('expense_cost_open'); if (c !== null) setCostOpen(c === '1'); } catch (e) {}
    }, []);
    const toggleCostOpen = () => setCostOpen(prev => { const n = !prev; try { localStorage.setItem('expense_cost_open', n ? '1' : '0'); } catch (e) {} return n; });
    const [groupMode, setGroupMode] = useState(false);
    useEffect(() => {
        try { setGroupMode(localStorage.getItem('expense_group_mode') === '1'); } catch (e) {}
    }, []);
    const changeGroupMode = (v) => { setGroupMode(v); try { localStorage.setItem('expense_group_mode', v ? '1' : '0'); } catch (e) {} };
    const getTxMonth = (t) => toMonthKey(t.accounting_date || t.date);

    // Danh sách tháng có dữ liệu (mới nhất trước)
    const monthOptions = useMemo(() => {
        const set = new Set();
        transactions.forEach(t => { const m = getTxMonth(t); if (m) set.add(m); });
        incomeMonthEntries.forEach(e => { if (e.month) set.add(e.month); });
        return [...set].sort().reverse();
    }, [transactions, incomeMonthEntries]);

    // Sản lượng đã lên (hóa đơn trước thuế) & tiền đã thu theo công trình, theo tháng đang lọc
    const incomeByProject = useMemo(() => {
        const map = {};
        incomeMonthEntries.forEach(e => {
            if (monthFilter && e.month !== monthFilter) return;
            if (!map[e.project]) map[e.project] = { invoiced: 0, received: 0 };
            map[e.project].invoiced += e.invoiced;
            map[e.project].received += e.received;
        });
        return map;
    }, [incomeMonthEntries, monthFilter]);

    useEffect(() => {
        try {
            const stored = localStorage.getItem('expense_report_type');
            if (stored === 'production' || stored === 'cashflow') setReportType(stored);
        } catch (e) {}
    }, []);

    const changeReportType = (type) => {
        setReportType(type);
        try { localStorage.setItem('expense_report_type', type); } catch (e) {}
    };

    useEffect(() => {
        const storedHidden = localStorage.getItem('expense_hidden_projects');
        if (storedHidden) {
            try {
                const parsed = JSON.parse(storedHidden);
                if (Array.isArray(parsed) && parsed.length > 0) {
                    setHiddenProjects(parsed);
                }
            } catch (e) {
                console.error("Error parsing hidden projects from local storage");
            }
        }
    }, []);

    const handleOpenPrompt = (project, currentValue, type, title) => {
        setPromptModal({
            isOpen: true,
            project,
            value: (currentValue !== null && currentValue !== undefined && currentValue !== '') ? currentValue.toString() : '',
            type,
            title
        });
    };

    const handleClosePrompt = () => {
        setPromptModal({ isOpen: false, project: '', value: '', type: '', title: '' });
    };

    const handleSubmitPrompt = () => {
        if (handleSaveTransactionValue && promptModal.type) {
            handleSaveTransactionValue(promptModal.project, promptModal.value, promptModal.type, promptModal.title);
        }
        handleClosePrompt();
    };

    const toggleHideProject = (projectName) => {
        setHiddenProjects(prev => {
            const isHidden = prev.includes(projectName);
            let next;
            if (!isHidden) {
                next = [...prev, projectName];
            } else {
                next = prev.filter(p => p !== projectName);
                if (next.length === 0) {
                    setShowHiddenList(false);
                }
            }
            try { localStorage.setItem('expense_hidden_projects', JSON.stringify(next)); } catch(e) {}
            return next;
        });
    };

    const renderExpense = (val) => {
        if (!val || val === 0) return '-';
        if (val > 0) {
            return <span className="text-red-500 font-bold">({formatCurrency(val)})</span>;
        }
        return <span className="text-green-600 font-bold">{formatCurrency(Math.abs(val))}</span>;
    };

    const expenseMatrixData = useMemo(() => {
        const scopedTx = monthFilter ? transactions.filter(t => getTxMonth(t) === monthFilter) : transactions;
        return projects.map(p => {
            const row = { project: p.name, total: 0 };
            SUMMARY_CATEGORIES.forEach(cat => {
                const amount = scopedTx
                    .filter(t => t.project_name === p.name && t.code?.toString().trim().replace(',', '.') === cat.code)
                    .reduce((sum, t) => sum + (t.debit || 0) - (t.credit || 0), 0);
                row[cat.code] = amount;
                row.total += amount;
            });
            return row;
        });
    }, [transactions, projects, monthFilter]);

    const filteredData = useMemo(() => {
        let result = expenseMatrixData;
        
        if (selectedFilterProjects.length > 0) {
            result = result.filter(d => selectedFilterProjects.includes(d.project));
        }

        if (filterText.trim()) {
            const searchTerms = filterText.toLowerCase().split(',').map(t => t.trim()).filter(t => t);
            result = result.filter(d => searchTerms.some(term => d.project.toLowerCase().includes(term)));
        }

        // Khi lọc theo tháng: tự ẩn công trình không phát sinh chi phí, hóa đơn hay tiền thu trong tháng
        if (monthFilter) {
            result = result.filter(d => {
                const inc = incomeByProject[d.project];
                const hasCost = SUMMARY_CATEGORIES.some(cat => d[cat.code] !== 0);
                return hasCost || (inc && (inc.invoiced !== 0 || inc.received !== 0));
            });
        }

        return result.filter(d => !hiddenProjects.includes(d.project));
    }, [expenseMatrixData, filterText, hiddenProjects, selectedFilterProjects, monthFilter, incomeByProject]);

    const transposedRows = useMemo(() => {
        return SUMMARY_CATEGORIES.map(cat => {
            const row = { category: cat, total: 0 };
            filteredData.forEach(d => {
                row[d.project] = d[cat.code];
                row.total += d[cat.code];
            });
            return row;
        });
    }, [filteredData]);

    const displayRows = useMemo(() => {
        if (!groupMode) return transposedRows;
        const mainCodes = GROUPED_DEFS.flatMap(g => g.codes);
        const sumRows = (rows, category) => {
            const out = { category, total: 0 };
            filteredData.forEach(d => { out[d.project] = rows.reduce((a, r) => a + (r[d.project] || 0), 0); });
            out.total = rows.reduce((a, r) => a + r.total, 0);
            return out;
        };
        const groups = GROUPED_DEFS.map(g => sumRows(transposedRows.filter(r => g.codes.includes(r.category.code)), { code: g.label, name: g.name }));
        const others = transposedRows.filter(r => !mainCodes.includes(r.category.code));
        groups.push(sumRows(others, { code: 'Vật tư phụ, vận chuyển, hồ sơ CN...', name: 'Còn lại', title: others.map(r => r.category.name).join(', ') }));
        return groups;
    }, [groupMode, transposedRows, filteredData]);

    const transposedTotals = useMemo(() => {
        const t = { total: 0 };
        filteredData.forEach(d => {
            t[d.project] = d.total;
            t.total += d.total;
        });
        return t;
    }, [filteredData]);

    return (
        <div className="animate-in fade-in duration-500">
            <header className="mb-3 flex justify-end">
                <div className="flex flex-wrap gap-2 w-full lg:w-auto relative">
                    <div className="flex items-center gap-2 bg-white border border-slate-300 rounded-lg px-3 py-1.5 shadow-sm w-full sm:w-56">
                        <Search size={15} className="text-slate-400 shrink-0" />
                        <input
                            type="text"
                            value={filterText}
                            onChange={(e) => setFilterText(e.target.value)}
                            placeholder="Tìm công trình (cách nhau dấu phẩy)"
                            title="Nhập nhiều công trình cách nhau bằng dấu phẩy ,"
                            className="bg-transparent outline-none text-sm font-medium text-slate-700 w-full"
                        />
                    </div>
                    {hiddenProjects.length > 0 && (
                        <div className="relative">
                            <button
                                onClick={() => setShowHiddenList(prev => !prev)}
                                className="flex items-center gap-1.5 bg-slate-200 hover:bg-slate-300 text-slate-700 text-sm px-3 py-2 rounded-lg font-bold transition-all shadow-sm h-full"
                                title="Danh sách công trình đã ẩn"
                            >
                                <EyeOff size={15} /> Đã ẩn ({hiddenProjects.length})
                            </button>
                            {showHiddenList && (<>
                                <div className="fixed inset-0 z-40" onClick={() => setShowHiddenList(false)}></div>
                                <div className="absolute right-0 top-full mt-2 w-72 bg-white border border-slate-200 rounded-xl shadow-xl z-50 flex flex-col max-h-80 animate-in fade-in slide-in-from-top-2 duration-150">
                                    <div className="p-2 border-b flex items-center justify-between gap-2">
                                        <span className="text-xs font-bold text-slate-600">Công trình đã ẩn</span>
                                        <button
                                            onClick={() => { setHiddenProjects([]); setShowHiddenList(false); try { localStorage.setItem('expense_hidden_projects', '[]'); } catch (e) {} }}
                                            className="text-xs text-blue-600 hover:text-blue-800 font-bold"
                                        >
                                            Hiện tất cả
                                        </button>
                                    </div>
                                    <div className="overflow-y-auto p-1.5 flex flex-col gap-0.5 custom-scrollbar">
                                        {hiddenProjects.map(p => (
                                            <button key={p} onClick={() => toggleHideProject(p)} className="flex items-center justify-between gap-2 text-left px-2 py-1.5 rounded-lg hover:bg-slate-100 text-sm font-medium text-slate-700" title="Bấm để hiện lại">
                                                <span className="truncate">{p}</span>
                                                <Eye size={14} className="text-slate-400 shrink-0" />
                                            </button>
                                        ))}
                                    </div>
                                </div>
                            </>)}
                        </div>
                    )}
                    <div className="flex rounded-lg border border-slate-300 bg-white p-0.5 shadow-sm" title="Cách hiển thị các mã chi phí">
                        <button onClick={() => changeGroupMode(false)} className={`px-3 py-1.5 rounded-md font-bold text-sm transition ${!groupMode ? 'bg-slate-800 text-white shadow' : 'text-slate-600 hover:bg-slate-100'}`}>Đủ mã CP</button>
                        <button onClick={() => changeGroupMode(true)} className={`px-3 py-1.5 rounded-md font-bold text-sm transition ${groupMode ? 'bg-slate-800 text-white shadow' : 'text-slate-600 hover:bg-slate-100'}`}>Gộp nhóm</button>
                    </div>
                    <div className="flex rounded-lg border border-slate-300 bg-white p-0.5 shadow-sm">
                        <button
                            onClick={() => changeReportType('cashflow')}
                            className={`px-3 py-1.5 rounded-md font-bold text-sm transition flex items-center gap-1.5 ${!isProduction ? 'bg-blue-600 text-white shadow' : 'text-slate-600 hover:bg-slate-100'}`}
                        >
                            <Wallet size={15} /> Báo cáo dòng tiền
                        </button>
                        <button
                            onClick={() => changeReportType('production')}
                            className={`px-3 py-1.5 rounded-md font-bold text-sm transition flex items-center gap-1.5 ${isProduction ? 'bg-blue-600 text-white shadow' : 'text-slate-600 hover:bg-slate-100'}`}
                        >
                            <BarChart3 size={15} /> Báo cáo sản lượng
                        </button>
                    </div>
                    <div className={`flex items-center gap-1.5 rounded-lg border px-2.5 shadow-sm ${monthFilter ? 'bg-blue-600 border-blue-600 text-white' : 'bg-white border-slate-300 text-slate-700'}`}>
                        <CalendarDays size={15} className={monthFilter ? 'text-white' : 'text-slate-400'} />
                        <select
                            value={monthFilter}
                            onChange={(e) => setMonthFilter(e.target.value)}
                            className="bg-transparent outline-none font-bold text-sm py-2 cursor-pointer"
                            title="Lọc báo cáo theo tháng"
                        >
                            <option value="" className="text-slate-800">Tất cả các tháng</option>
                            {monthOptions.map(m => (
                                <option key={m} value={m} className="text-slate-800">{formatMonthLabel(m)}</option>
                            ))}
                        </select>
                    </div>
                    <div className="relative flex-1 lg:flex-none">
                        <button 
                            onClick={() => setIsFilterDropdownOpen(!isFilterDropdownOpen)} 
                            className={`w-full justify-center px-4 py-2 rounded-lg font-bold transition flex items-center gap-2 ${selectedFilterProjects.length > 0 ? 'bg-blue-600 text-white hover:bg-blue-700 shadow-md' : 'bg-white border border-slate-300 text-slate-700 hover:bg-slate-50'}`}
                        >
                            <Filter size={16} className={selectedFilterProjects.length > 0 ? 'text-white' : 'text-slate-400'} /> 
                            {selectedFilterProjects.length > 0 ? `Đã lọc (${selectedFilterProjects.length})` : 'Lọc công trình'} 
                            <ChevronDown size={14} className={selectedFilterProjects.length > 0 ? 'text-white' : 'text-slate-400'} />
                        </button>
                        {isFilterDropdownOpen && (
                            <>
                                <div className="fixed inset-0 z-40" onClick={() => setIsFilterDropdownOpen(false)}></div>
                                <div className="absolute right-0 top-full mt-2 w-72 bg-white rounded-xl shadow-2xl border border-slate-200 z-50 overflow-hidden flex flex-col max-h-[400px] animate-in fade-in slide-in-from-top-2 duration-200">
                                    <div className="p-3 border-b border-slate-100 flex justify-between items-center bg-slate-50 flex-shrink-0">
                                        <span className="font-bold text-slate-700 text-sm">Lọc theo công trình</span>
                                        {selectedFilterProjects.length > 0 && (
                                            <button 
                                                onClick={() => setSelectedFilterProjects([])}
                                                className="text-xs text-blue-600 hover:text-blue-800 font-bold"
                                            >
                                                Bỏ lọc tất cả
                                            </button>
                                        )}
                                    </div>
                                    <div className="overflow-y-auto p-2 flex flex-col gap-1 custom-scrollbar">
                                        {projects.map(p => (
                                            <label 
                                                key={p.name}
                                                className="flex items-center gap-3 p-2 hover:bg-slate-100 rounded-lg cursor-pointer transition-colors"
                                            >
                                                <input 
                                                    type="checkbox"
                                                    checked={selectedFilterProjects.includes(p.name)}
                                                    onChange={(e) => {
                                                        if (e.target.checked) {
                                                            setSelectedFilterProjects([...selectedFilterProjects, p.name]);
                                                        } else {
                                                            setSelectedFilterProjects(selectedFilterProjects.filter(name => name !== p.name));
                                                        }
                                                    }}
                                                    className="rounded border-slate-300 text-blue-600 focus:ring-blue-500 cursor-pointer w-4 h-4"
                                                />
                                                <span className="text-sm font-medium text-slate-700 truncate">{p.name}</span>
                                            </label>
                                        ))}
                                    </div>
                                </div>
                            </>
                        )}
                    </div>
                    <button onClick={() => handleCopyTable('expense-table')} className="flex-1 lg:flex-none justify-center bg-slate-800 text-white px-4 py-2 rounded-lg font-bold hover:bg-slate-700 transition flex items-center gap-2">
                        <Copy size={16} /> Copy Bảng
                    </button>
                    <button onClick={() => {
                        const t = document.getElementById('expense-table');
                        if(t){
                            const printTableWidth = Math.max(550, 200 + filteredData.length * 220);
                            const printCSS = `
                                *{box-sizing:border-box;margin:0;padding:0}
                                body{font-family:Arial,sans-serif;font-size:10px;padding:20px;color:#000!important;background:#fff!important}
                                h2{text-align:center;font-size:16px;margin-bottom:15px;font-weight:bold;color:#000!important;text-transform:uppercase;letter-spacing:1px}
                                .print-container{display:flex;justify-content:center;width:100%;margin-top:20px}
                                table{border-collapse:collapse;width:${printTableWidth}px;max-width:100%;font-size:10px;box-shadow:0 0 10px rgba(0,0,0,0.05)}
                                th,td{border:1px solid #bbb!important;padding:6px 8px!important;text-align:left!important;vertical-align:middle!important;color:#000!important;background:#fff!important}
                                thead th:first-child,tbody td:first-child,tfoot td:first-child{text-align:left!important;font-weight:bold;font-size:10px}
                                thead th{background:#f2f2f2!important;font-weight:bold;text-align:center!important;font-size:10px}
                                tbody tr:nth-child(even) td{background:#fafafa!important}
                                tfoot td{background:#e8e8e8!important;font-weight:bold;color:#000!important;font-size:10.5px}
                                .empty-column{display:none!important}
                                button, .opacity-0, svg, .absolute{display:none!important}
                                th span{margin-left:0!important;display:block;text-align:center}
                                @media print{body{padding:10px}@page{size:landscape;margin:1cm}}
                            `;
                            const w = window.open('','_blank','width=1400,height=800');
                            w.document.write(`<html><head><title>${reportTitle}</title><style>${printCSS}</style></head><body><h2>${reportTitle}</h2><div class="print-container">${t.outerHTML}</div></body></html>`);
                            w.document.close();
                            setTimeout(()=>{w.print();},800);
                        }
                    }} className="flex-1 lg:flex-none justify-center bg-purple-600 text-white px-4 py-2 rounded-lg font-bold hover:bg-purple-700 transition flex items-center gap-2">
                        <Printer size={16} /> In Bảng
                    </button>
                    <button onClick={() => exportTableToExcel('expense-table', isProduction ? 'BaoCaoSanLuong' : 'BaoCaoDongTien')} className="flex-1 lg:flex-none justify-center bg-green-600 text-white px-4 py-2 rounded-lg font-bold hover:bg-green-700 transition flex items-center gap-2">
                        <Download size={16} /> Xuất Excel
                    </button>
                </div>
            </header>

            <div className="bg-white rounded-2xl shadow-sm border border-slate-200 overflow-hidden" style={{ height: 'calc(100vh - 120px)', minHeight: '400px', display: 'flex', flexDirection: 'column' }}>
                <div className="overflow-auto custom-scrollbar flex-1" style={{ overflowX: 'auto', overflowY: 'auto' }}>
                    <table id="expense-table" className="w-full text-left text-sm border-collapse">
                        <thead>
                            <tr className="bg-slate-100 text-slate-700 text-[11px] uppercase tracking-wider">
                                <th className="p-3 border-b border-r border-slate-200 font-bold sticky left-0 top-0 bg-slate-100 z-30 w-[180px] min-w-[180px] max-w-[180px]">
                                    Chi tiết
                                </th>
                                {filteredData.map(d => (
                                    <th 
                                        key={d.project} 
                                        className="p-3 border-b border-r border-slate-200 font-bold text-center align-middle w-[150px] min-w-[150px] max-w-[200px] hover:bg-slate-200 transition-colors group relative sticky top-0 bg-slate-100 z-20 shadow-[0_1px_2px_rgba(0,0,0,0.05)]"
                                    >
                                        <div className="flex items-center justify-center gap-1">
                                            <div className="opacity-0 group-hover:opacity-100 flex gap-1 transition-all absolute left-1 top-1">
                                                <button 
                                                    onClick={(e) => { e.stopPropagation(); toggleHideProject(d.project); }}
                                                    className="p-1 text-slate-400 hover:text-red-500 rounded focus:opacity-100 bg-white shadow-sm border border-slate-200"
                                                    title="Ẩn công trình này"
                                                >
                                                    <EyeOff size={14} />
                                                </button>
                                            </div>
                                            <span className="cursor-pointer whitespace-normal break-words text-center leading-snug px-4" title="Nhấp đúp để xem chi tiết công trình" onDoubleClick={() => onProjectDoubleClick && onProjectDoubleClick(d.project)}>
                                                {d.project}
                                            </span>
                                        </div>
                                    </th>
                                ))}
                                <th className="p-3 border-b border-slate-200 sticky top-0 bg-slate-100 z-20 w-full min-w-[50px] empty-column"></th>
                            </tr>
                        </thead>
                        <tbody>
                            <tr className="bg-slate-200 border-b border-slate-300 cursor-pointer select-none" onClick={toggleTopOpen}>
                                <td className="p-2 px-3 border-r border-slate-300 font-bold sticky left-0 bg-slate-200 z-10 text-slate-700 text-[11px] uppercase w-[180px] min-w-[180px] max-w-[180px]">
                                    <span className="flex items-center gap-1"><ChevronDown size={14} className={`transition-transform ${topOpen ? '' : '-rotate-90'}`} /> Thông tin hợp đồng</span>
                                </td>
                                {filteredData.map(d => (<td key={d.project} data-excel-value="" className="border-r border-slate-300 w-[150px] min-w-[150px] max-w-[200px]"></td>))}
                                <td className="empty-column"></td>
                            </tr>
                            {topOpen && TOP_ROWS.filter(r => !hiddenTopRows.includes(r.key)).map(r => (
                                <tr key={r.key} className="border-b bg-white hover:bg-blue-50 group/top">
                                    <td className="p-3 border-r border-slate-100 font-bold sticky left-0 bg-white z-10 text-slate-800 w-[180px] min-w-[180px] max-w-[180px] leading-tight">
                                        <div className="flex items-start justify-between gap-1">
                                            <span>{r.label}</span>
                                            <button onClick={() => toggleTopRow(r.key)} className="opacity-0 group-hover/top:opacity-100 p-1 text-slate-400 hover:text-red-500 rounded bg-white border border-slate-200 shrink-0" title="Ẩn dòng này"><EyeOff size={12} /></button>
                                        </div>
                                    </td>
                                    {filteredData.map(d => {
                                        const v = r.getValue(d.project);
                                        return (
                                            <td key={d.project} data-excel-value={v !== 0 ? v : ''} className="p-3 border-r border-slate-100 text-right w-[150px] min-w-[150px] max-w-[200px]">
                                                {v !== 0 ? <span className={`font-bold ${r.color}`}>{formatCurrency(v)}</span> : '-'}
                                            </td>
                                        );
                                    })}
                                    <td className="p-3 border-slate-100 w-full empty-column"></td>
                                </tr>
                            ))}
                            {topOpen && hiddenTopRows.length > 0 && (
                                <tr className="bg-slate-50 border-b">
                                    <td colSpan={filteredData.length + 2} className="p-1.5 px-3 text-[11px] text-slate-500 sticky left-0">
                                        Đã ẩn: {TOP_ROWS.filter(r => hiddenTopRows.includes(r.key)).map(r => (
                                            <button key={r.key} onClick={() => toggleTopRow(r.key)} className="ml-1 inline-flex items-center gap-1 bg-white border border-slate-200 rounded px-2 py-0.5 font-bold hover:bg-slate-100"><Eye size={11} /> {r.label}</button>
                                        ))}
                                    </td>
                                </tr>
                            )}
                            <tr className="bg-slate-200 border-b border-slate-300 cursor-pointer select-none" onClick={toggleCostOpen}>
                                <td className="p-2 px-3 border-r border-slate-300 font-bold sticky left-0 bg-slate-200 z-10 text-slate-700 text-[11px] uppercase w-[180px] min-w-[180px] max-w-[180px]">
                                    <span className="flex items-center gap-1"><ChevronDown size={14} className={`transition-transform ${costOpen ? '' : '-rotate-90'}`} /> Thông tin chi phí</span>
                                </td>
                                {filteredData.map(d => (<td key={d.project} data-excel-value="" className="border-r border-slate-300 w-[150px] min-w-[150px] max-w-[200px]"></td>))}
                                <td className="empty-column"></td>
                            </tr>
                            {costOpen && displayRows.map((row) => (
                                <tr 
                                    key={row.category.code} 
                                    className="border-b transition bg-white even:bg-slate-100 hover:bg-blue-50"
                                >
                                    <td className="p-3 border-r border-slate-100 font-bold sticky left-0 bg-inherit z-10 text-slate-800 w-[180px] min-w-[180px] max-w-[180px]" title={row.category.title || row.category.name}>
                                        {row.category.name}
                                        <div className="text-[10px] text-slate-500 font-normal mt-0.5 leading-tight">{row.category.code}</div>
                                    </td>
                                    {filteredData.map(d => (
                                        <td key={d.project} data-excel-value={row[d.project] !== 0 ? -row[d.project] : ''} className="p-3 border-r border-slate-100 text-right w-[150px] min-w-[150px] max-w-[200px]">
                                            {renderExpense(row[d.project])}
                                        </td>
                                    ))}
                                    <td className="p-3 border-slate-100 w-full empty-column"></td>
                                </tr>
                            ))}
                        </tbody>
                        <tfoot className={`bg-black text-white font-bold ${isProduction ? 'text-sm [&_td]:!py-3' : 'text-xs'} sticky bottom-0 z-30 shadow-[0_-4px_6px_-1px_rgba(0,0,0,0.1)]`}>
                            <tr className="bg-black">
                                <td className="p-1.5 px-3 border-r border-t-[3px] border-t-slate-400 border-slate-800 sticky left-0 bg-black z-40 uppercase w-[180px] min-w-[180px] max-w-[180px]">TỔNG CHI PHÍ</td>
                                {filteredData.map(d => (
                                    <td key={d.project} data-excel-value={transposedTotals[d.project] !== 0 ? -transposedTotals[d.project] : ''} className="p-1.5 px-3 border-r border-t-[3px] border-t-slate-400 border-slate-800 bg-black text-right w-[150px] min-w-[150px] max-w-[200px]">
                                        {renderExpense(transposedTotals[d.project])}
                                    </td>
                                ))}
                                <td className="p-1.5 px-3 border-t-[3px] border-t-slate-400 border-slate-800 bg-black w-full empty-column"></td>
                            </tr>
                            {isProduction && (
                            <tr className="bg-black border-t border-slate-800">
                                <td className="p-1.5 px-3 border-r border-slate-800 sticky left-0 bg-black z-40 uppercase w-[180px] min-w-[180px] max-w-[180px] whitespace-nowrap">SẢN LƯỢNG ĐÃ LÊN</td>
                                {filteredData.map(d => {
                                    const invoiced = incomeByProject[d.project]?.invoiced || 0;
                                    return (
                                        <td key={d.project} data-excel-value={invoiced !== 0 ? invoiced : ''} className="p-1.5 px-3 border-r border-slate-800 bg-black text-right w-[150px] min-w-[150px] max-w-[200px]" title="Tổng giá trị xuất hóa đơn trước thuế">
                                            {invoiced !== 0 ? <span className="text-sky-400 font-bold">{formatCurrency(invoiced)}</span> : '-'}
                                        </td>
                                    );
                                })}
                                <td className="p-1.5 px-3 border-slate-800 bg-black w-full empty-column"></td>
                            </tr>
                            )}
                            {!isProduction && monthFilter && (<>
                            <tr className="bg-black border-t border-slate-800">
                                <td className="p-1.5 px-3 border-r border-slate-800 sticky left-0 bg-black z-40 uppercase w-[180px] min-w-[180px] max-w-[180px] whitespace-nowrap">ĐÃ THU TRONG THÁNG</td>
                                {filteredData.map(d => {
                                    // Quy đổi trước VAT giống Đã thu tổng (chia 1.08)
                                    const received = Math.round((incomeByProject[d.project]?.received || 0) / 1.08);
                                    return (
                                        <td key={d.project} data-excel-value={received !== 0 ? received : ''} className="p-1.5 px-3 border-r border-slate-800 bg-black text-right w-[150px] min-w-[150px] max-w-[200px]" title="Tiền thực nhận trong tháng (quy về trước VAT)">
                                            {received !== 0 ? <span className="text-sky-400 font-bold">{formatCurrency(received)}</span> : '-'}
                                        </td>
                                    );
                                })}
                                <td className="p-1.5 px-3 border-slate-800 bg-black w-full empty-column"></td>
                            </tr>
                            <tr className="bg-black border-t border-slate-800">
                                <td className="p-1.5 px-3 border-r border-slate-800 sticky left-0 bg-black z-40 uppercase w-[180px] min-w-[180px] max-w-[180px] whitespace-nowrap">LỢI NHUẬN</td>
                                {filteredData.map(d => {
                                    const received = Math.round((incomeByProject[d.project]?.received || 0) / 1.08);
                                    const profit = received - (transposedTotals[d.project] || 0);
                                    return (
                                        <td key={d.project} data-excel-value={profit !== 0 ? profit : ''} className="p-1.5 px-3 border-r border-slate-800 bg-black text-right w-[150px] min-w-[150px] max-w-[200px]" title="Đã thu trong tháng - Tổng chi phí trong tháng">
                                            {profit !== 0 ? (
                                                <span className={`font-bold ${profit > 0 ? 'text-emerald-400' : 'text-red-400'}`}>
                                                    {profit > 0 ? formatCurrency(profit) : `(${formatCurrency(Math.abs(profit))})`}
                                                </span>
                                            ) : '-'}
                                        </td>
                                    );
                                })}
                                <td className="p-1.5 px-3 border-slate-800 bg-black w-full empty-column"></td>
                            </tr>
                            </>)}
                            {!isProduction && (<>
                            {!monthFilter && (<>
                            <tr className="bg-black border-t border-slate-800">
                                <td className="p-1.5 px-3 border-r border-slate-800 sticky left-0 bg-black z-40 uppercase w-[180px] min-w-[180px] max-w-[180px] leading-tight">ĐÃ THU</td>
                                {filteredData.map(d => {
                                    const projData = dashboardData.find(item => item.project === d.project);
                                    const totalReceivedBeforeVat = projData ? projData.totalReceivedBeforeVat : 0;
                                    return (
                                        <td key={d.project} data-excel-value={totalReceivedBeforeVat !== 0 ? totalReceivedBeforeVat : ''} className="p-1.5 px-3 border-r border-slate-800 bg-black text-right w-[150px] min-w-[150px] max-w-[200px]">
                                            {totalReceivedBeforeVat !== 0 ? <span className="text-sky-400 font-bold">{formatCurrency(totalReceivedBeforeVat)}</span> : '-'}
                                        </td>
                                    );
                                })}
                                <td className="p-1.5 px-3 border-slate-800 bg-black w-full empty-column"></td>
                            </tr>
                            <tr className="bg-black border-t border-slate-800">
                                <td className="p-1.5 px-3 border-r border-slate-800 sticky left-0 bg-black z-40 uppercase w-[180px] min-w-[180px] max-w-[180px] leading-tight">CHƯA THU</td>
                                {filteredData.map(d => {
                                    const projData = dashboardData.find(item => item.project === d.project);
                                    const unreceivedPhaseBeforeVat = projData ? projData.unreceivedPhaseBeforeVat : 0;
                                    return (
                                        <td key={d.project} data-excel-value={unreceivedPhaseBeforeVat !== 0 ? unreceivedPhaseBeforeVat : ''} className="p-1.5 px-3 border-r border-slate-800 bg-black text-right w-[150px] min-w-[150px] max-w-[200px]">
                                            {unreceivedPhaseBeforeVat !== 0 ? <span className="text-purple-300 font-bold">{formatCurrency(unreceivedPhaseBeforeVat)}</span> : '-'}
                                        </td>
                                    );
                                })}
                                <td className="p-1.5 px-3 border-slate-800 bg-black w-full empty-column"></td>
                            </tr>
                            <tr className="bg-black border-t border-slate-800">
                                <td className="p-1.5 px-3 border-r border-slate-800 sticky left-0 bg-black z-40 uppercase w-[180px] min-w-[180px] max-w-[180px] leading-tight">LỢI NHUẬN CHƯA THU</td>
                                {filteredData.map(d => {
                                    const projData = dashboardData.find(item => item.project === d.project);
                                    const uncollectedProfit = projData ? projData.uncollectedProfit : 0;
                                    return (
                                        <td key={d.project} data-excel-value={uncollectedProfit !== 0 ? uncollectedProfit : ''} className="p-1.5 px-3 border-r border-slate-800 bg-black text-right w-[150px] min-w-[150px] max-w-[200px]">
                                            {uncollectedProfit !== 0 ? (
                                                <span className={`font-bold ${uncollectedProfit > 0 ? 'text-blue-400' : 'text-red-400'}`}>
                                                    {uncollectedProfit > 0 ? formatCurrency(uncollectedProfit) : `(${formatCurrency(Math.abs(uncollectedProfit))})`}
                                                </span>
                                            ) : '-'}
                                        </td>
                                    );
                                })}
                                <td className="p-1.5 px-3 border-slate-800 bg-black w-full empty-column"></td>
                            </tr>
                            <tr className="bg-black border-t border-slate-800">
                                <td className="p-1.5 px-3 border-r border-slate-800 sticky left-0 bg-black z-40 uppercase w-[180px] min-w-[180px] max-w-[180px]">LỢI NHUẬN</td>
                                {filteredData.map(d => {
                                    const projData = dashboardData.find(item => item.project === d.project);
                                    const profit = projData ? projData.profit : 0;
                                    return (
                                        <td key={d.project} data-excel-value={profit !== 0 ? profit : ''} className="p-1.5 px-3 border-r border-slate-800 bg-black text-right w-[150px] min-w-[150px] max-w-[200px]">
                                            {profit !== 0 ? (
                                                <span className={`font-bold ${profit > 0 ? 'text-blue-400' : 'text-red-400'}`}>
                                                    {profit > 0 ? formatCurrency(profit) : `(${formatCurrency(Math.abs(profit))})`}
                                                </span>
                                            ) : '-'}
                                        </td>
                                    );
                                })}
                                <td className="p-1.5 px-3 border-slate-800 bg-black w-full empty-column"></td>
                            </tr>
                            </>)}
                            <tr className="bg-black border-t border-slate-800">
                                <td className="p-1.5 px-3 border-r border-slate-800 sticky left-0 bg-black z-40 uppercase w-[180px] min-w-[180px] max-w-[180px] leading-tight">TẠM ỨNG CHƯA THU HỒI</td>
                                {filteredData.map(d => {
                                    const tx = transactions?.find(t => t.project_name === d.project && t.code === 'UNRECOVERED_ADVANCE');
                                    const defaultTitle = 'Tạm ứng chưa thu hồi';
                                    const editVal = tx ? ((tx.note && tx.note !== defaultTitle) ? tx.note : (tx.debit !== null && tx.debit !== undefined && Number(tx.debit) !== 0 ? formatCurrency(tx.debit) : '')) : '';
                                    const excelVal = tx ? (tx.debit !== null && tx.debit !== undefined && Number(tx.debit) !== 0 ? tx.debit : ((tx.note && tx.note !== defaultTitle) ? tx.note : '')) : '';
                                    return (
                                        <td 
                                            key={d.project} 
                                            data-excel-value={excelVal} 
                                            onClick={() => handleOpenPrompt(d.project, editVal, 'UNRECOVERED_ADVANCE', defaultTitle)}
                                            className="p-1.5 px-3 border-r border-slate-800 bg-black text-right w-[150px] min-w-[150px] max-w-[200px] hover:bg-slate-900 cursor-pointer transition-colors"
                                            title="Nhấp để nhập Tạm ứng chưa thu hồi"
                                        >
                                            {tx && (tx.debit !== null && tx.debit !== undefined && Number(tx.debit) !== 0) ? (
                                                <span className="text-amber-400 font-bold">{formatCurrency(tx.debit)}</span>
                                            ) : tx && (tx.note && tx.note !== defaultTitle) ? (
                                                <span className="text-amber-400 font-bold">{tx.note}</span>
                                            ) : (
                                                <span className="text-slate-500 font-normal italic text-xs hover:text-amber-300">Nhập số/chữ...</span>
                                            )}
                                        </td>
                                    );
                                })}
                                <td className="p-1.5 px-3 border-slate-800 bg-black w-full empty-column"></td>
                            </tr>
                            <tr className="bg-black border-t border-slate-800">
                                <td className="p-1.5 px-3 border-r border-slate-800 sticky left-0 bg-black z-40 uppercase w-[180px] min-w-[180px] max-w-[180px] leading-tight">GIÁ TRỊ BẢO LƯU</td>
                                {filteredData.map(d => {
                                    const tx = transactions?.find(t => t.project_name === d.project && t.code === 'RETENTION_VALUE');
                                    const defaultTitle = 'Giá trị bảo lưu';
                                    const editVal = tx ? ((tx.note && tx.note !== defaultTitle) ? tx.note : (tx.debit !== null && tx.debit !== undefined && Number(tx.debit) !== 0 ? formatCurrency(tx.debit) : '')) : '';
                                    const excelVal = tx ? (tx.debit !== null && tx.debit !== undefined && Number(tx.debit) !== 0 ? tx.debit : ((tx.note && tx.note !== defaultTitle) ? tx.note : '')) : '';
                                    return (
                                        <td 
                                            key={d.project} 
                                            data-excel-value={excelVal} 
                                            onClick={() => handleOpenPrompt(d.project, editVal, 'RETENTION_VALUE', defaultTitle)}
                                            className="p-1.5 px-3 border-r border-slate-800 bg-black text-right w-[150px] min-w-[150px] max-w-[200px] hover:bg-slate-900 cursor-pointer transition-colors"
                                            title="Nhấp để nhập Giá trị bảo lưu"
                                        >
                                            {tx && (tx.debit !== null && tx.debit !== undefined && Number(tx.debit) !== 0) ? (
                                                <span className="text-emerald-400 font-bold">{formatCurrency(tx.debit)}</span>
                                            ) : tx && (tx.note && tx.note !== defaultTitle) ? (
                                                <span className="text-emerald-400 font-bold">{tx.note}</span>
                                            ) : (
                                                <span className="text-slate-500 font-normal italic text-xs hover:text-emerald-300">Nhập số/chữ...</span>
                                            )}
                                        </td>
                                    );
                                })}
                                <td className="p-1.5 px-3 border-slate-800 bg-black w-full empty-column"></td>
                            </tr>
                            </>)}
                            {isProduction && (
                            <tr className="bg-black border-t border-slate-800">
                                <td className="p-1.5 px-3 border-r border-slate-800 sticky left-0 bg-black z-40 uppercase w-[180px] min-w-[180px] max-w-[180px] whitespace-nowrap">LỢI NHUẬN</td>
                                {filteredData.map(d => {
                                    // Lợi nhuận = Sản lượng đã lên - Tổng chi phí (chi phí dương = khoản chi)
                                    const invoiced = incomeByProject[d.project]?.invoiced || 0;
                                    const profit = invoiced - (transposedTotals[d.project] || 0);
                                    return (
                                        <td key={d.project} data-excel-value={profit !== 0 ? profit : ''} className="p-1.5 px-3 border-r border-slate-800 bg-black text-right w-[150px] min-w-[150px] max-w-[200px]" title="Sản lượng đã lên - Tổng chi phí">
                                            {profit !== 0 ? (
                                                <span className={`font-bold ${profit > 0 ? 'text-emerald-400' : 'text-red-400'}`}>
                                                    {profit > 0 ? formatCurrency(profit) : `(${formatCurrency(Math.abs(profit))})`}
                                                </span>
                                            ) : '-'}
                                        </td>
                                    );
                                })}
                                <td className="p-1.5 px-3 border-slate-800 bg-black w-full empty-column"></td>
                            </tr>
                            )}
                        </tfoot>
                    </table>
                </div>
            </div>
            {/* Modal Prompt Nhập số / chữ */}
            {promptModal.isOpen && (
                <div className="fixed inset-0 z-[999] flex items-center justify-center p-4">
                    <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-sm" onClick={handleClosePrompt}></div>
                    <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-sm overflow-hidden z-10 animate-in fade-in zoom-in-95 duration-200">
                        <div className="bg-slate-50 border-b border-slate-200 px-5 py-4">
                            <h3 className="font-bold text-slate-800 text-lg">{promptModal.title || 'Nhập dữ liệu'}</h3>
                            <p className="text-slate-500 text-sm mt-1">Công trình: <span className="font-bold text-blue-600">{promptModal.project}</span></p>
                        </div>
                        <div className="p-5">
                            <input 
                                type="text"
                                autoFocus
                                value={promptModal.value}
                                onChange={(e) => setPromptModal({ ...promptModal, value: e.target.value })}
                                onKeyDown={(e) => {
                                    if(e.key === 'Enter') handleSubmitPrompt();
                                    if(e.key === 'Escape') handleClosePrompt();
                                }}
                                placeholder="Ví dụ: 10.000.000 hoặc Nhập chữ..."
                                className="w-full text-center text-xl font-bold p-3 border-2 border-slate-200 rounded-xl outline-none focus:border-blue-500 focus:ring-4 focus:ring-blue-500/20 text-blue-600 transition-all placeholder:text-slate-300 placeholder:font-normal"
                            />
                        </div>
                        <div className="flex gap-2 p-4 bg-slate-50 border-t border-slate-100">
                            <button onClick={handleClosePrompt} className="flex-1 py-2.5 bg-white border border-slate-300 rounded-xl font-bold text-slate-600 hover:bg-slate-50 hover:text-slate-800 transition shadow-sm">Hủy</button>
                            <button onClick={handleSubmitPrompt} className="flex-1 py-2.5 bg-blue-600 rounded-xl font-bold text-white hover:bg-blue-700 transition shadow-lg shadow-blue-600/30">Lưu lại</button>
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
}
