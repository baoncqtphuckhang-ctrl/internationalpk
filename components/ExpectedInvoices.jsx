import React, { useState, useEffect, useMemo, useCallback } from 'react';
import { FileSpreadsheet, Plus, X, Edit2, Trash2, CheckCircle2, Search, Download, RotateCcw, ChevronDown, ChevronRight, Printer, Copy, Upload, Eye, EyeOff, ZoomIn, ZoomOut, Coins } from 'lucide-react';
import { formatCurrency, parseVietnameseNumber, normalizePdfUrl, comparePhases } from '@/lib/utils';
import { supabase } from '@/lib/supabase';
import ConfirmModal from '@/components/ConfirmModal';

const CUSTOMER_DEBT_COLUMN_STORAGE_KEY = 'cbpro_expected_customer_debt_visible_columns_v2';
const EXPECTED_INVOICES_STORAGE_KEY = 'expected_invoices';
const EXPECTED_INVOICES_BACKUP_KEY = 'expected_invoices_backups_v1';
const EXPECTED_INVOICES_QUARANTINE_KEY = 'expected_invoices_quarantine_v1';
const MAX_EXPECTED_INVOICE_BACKUPS = 30;
const DEFAULT_CUSTOMER_DEBT_VISIBLE_COLUMNS = {
    stt: true,
    name: true,
    phase: true,
    expected: true,
    actual: true,
    remaining: true,
    dueDate: true,
    status: true,
    invoiceNo: true,
    invoiceDate: true,
    contractNo: true,
    voucherNo: true
};

const getCurrentMonthValue = () => {
    const now = new Date();
    return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
};

const formatMonthLabel = (value) => {
    if (!value) return '';
    const normalized = String(value).trim();
    if (/^\d{4}-\d{2}$/.test(normalized)) {
        const [year, month] = normalized.split('-');
        return `${month}/${year}`;
    }
    return normalized;
};

const normalizeMonthValue = (value) => {
    if (!value) return '';
    const normalized = String(value).trim();
    if (/^\d{4}-\d{2}$/.test(normalized)) return normalized;
    const slashMatch = normalized.match(/^(\d{1,2})\/(\d{4})$/);
    if (slashMatch) {
        return `${slashMatch[2]}-${String(slashMatch[1]).padStart(2, '0')}`;
    }
    return normalized;
};

const getMonthFromDateValue = (dateValue) => {
    if (!dateValue) return '';
    const value = String(dateValue).trim();
    const isoMatch = value.match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (isoMatch) return `${isoMatch[1]}-${isoMatch[2]}`;
    const vnMatch = value.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
    if (vnMatch) return `${vnMatch[3]}-${String(vnMatch[2]).padStart(2, '0')}`;
    return '';
};

const getComparableDateValue = (dateValue) => {
    if (!dateValue) return '';
    const value = String(dateValue).trim();
    const isoMatch = value.match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (isoMatch) return `${isoMatch[1]}-${isoMatch[2]}-${isoMatch[3]}`;
    const vnMatch = value.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
    if (vnMatch) return `${vnMatch[3]}-${String(vnMatch[2]).padStart(2, '0')}-${String(vnMatch[1]).padStart(2, '0')}`;
    return value;
};

const addBusinessDays = (dateValue, days) => {
    const startDate = new Date(dateValue);
    if (Number.isNaN(startDate.getTime())) return null;

    const dueDate = new Date(startDate.getTime());
    let added = 0;
    while (added < days) {
        dueDate.setDate(dueDate.getDate() + 1);
        if (dueDate.getDay() !== 0 && dueDate.getDay() !== 6) {
            added++;
        }
    }
    return dueDate;
};

const normalizeKeyPart = (value) => String(value || '').trim().toLowerCase();

const getExpectedInvoiceKey = (inv = {}) => {
    const projectName = normalizeKeyPart(inv.projectName);
    const phase = normalizeKeyPart(inv.phase);
    const invoiceMonth = getMonthFromDateValue(inv.invoice_date) || normalizeMonthValue(inv.invoice_month || inv.created_at?.slice(0, 7) || '');
    const teamName = normalizeKeyPart(inv.teamName);
    const paymentPeriod = normalizeKeyPart(inv.payment_period);
    if (teamName || paymentPeriod) {
        return ['team', projectName, phase, paymentPeriod, teamName].join('__');
    }
    return ['invoice', projectName, phase, invoiceMonth].join('__');
};

const dedupeExpectedInvoices = (rows = []) => {
    const seen = new Map();
    rows.forEach(row => {
        if (row.teamName && row.periodAdvance === undefined) {
            row.periodAdvance = row.vatAmount || 0;
        }
        const key = getExpectedInvoiceKey(row);
        if (!seen.has(key)) {
            seen.set(key, row);
            return;
        }

        const current = seen.get(key);
        const currentTime = new Date(current?.created_at || 0).getTime();
        const nextTime = new Date(row?.created_at || 0).getTime();

        if (nextTime >= currentTime) {
            seen.set(key, row);
        }
    });
    return Array.from(seen.values());
};

const TEAM_ACCOUNT_FIELDS = ['account_name', 'account_number', 'bank_name'];

const getBankCodeForQR = (bankFullName) => {
    if (!bankFullName) return '';
    const match = bankFullName.match(/^([A-Z0-9]+)\s*-/i);
    if (match) return match[1];
    return bankFullName.trim().replace(/\s+/g, '');
};

const cleanAccountFieldValue = (value) => String(value || '').trim();

// `teamValue` is the "Thực chi" column: the net amount actually paid to the team
// in this payment period. Never use accumulatedAdvance or preTaxValue for posting.
const getActualTeamExpense = (invoice = {}) => Math.max(0, Number(invoice.teamValue) || 0);

const buildMissingTeamAccountPatch = (dbRow = {}, localRow = {}) => {
    const patch = {};

    TEAM_ACCOUNT_FIELDS.forEach(field => {
        const dbValue = cleanAccountFieldValue(dbRow[field]);
        const localValue = cleanAccountFieldValue(localRow[field]);
        if (!dbValue && localValue) {
            patch[field] = localValue;
        }
    });

    return patch;
};

const syncLocalTeamAccountInfoToSupabase = async (dbRows = [], localRows = []) => {
    const dbByKey = new Map(dbRows.map(row => [getExpectedInvoiceKey(row), row]));
    const updates = [];

    localRows.forEach(localRow => {
        const dbRow = dbByKey.get(getExpectedInvoiceKey(localRow));
        if (!dbRow?.id) return;

        const patch = buildMissingTeamAccountPatch(dbRow, localRow);
        if (Object.keys(patch).length === 0) return;

        updates.push({ id: dbRow.id, patch });
        Object.assign(dbRow, patch);
    });

    if (updates.length === 0) return 0;

    let synced = 0;
    for (const update of updates) {
        const { error } = await supabase
            .from('expected_invoices')
            .update(update.patch)
            .eq('id', update.id);

        if (error) {
            console.warn('Failed to sync local team account info:', error);
            continue;
        }
        synced += 1;
    }

    return synced;
};

const ALL_ACCUMULATED_TEAMS = '__all_accumulated__';

const normalizeTeamText = (value) => String(value || '').normalize('NFC').trim().replace(/\s+/g, ' ').toUpperCase();

// Cùng một tổ đội nhưng gõ khác tên. "DK VÕ NGỌC LÂM" và "VÕ NGỌC LÂM" là hai đội khác nhau.
const TEAM_NAME_ALIASES = { 'DK PHẠM VĂN SỐ': 'DK PHẠM VĂN SỐ G9' };
const canonicalTeamName = (value) => {
    const name = normalizeTeamText(value)
        .replace(/NGYỄN/g, 'NGUYỄN')
        .replace(/THUÝ/g, 'THÚY');
    return TEAM_NAME_ALIASES[name] || name;
};
const normalizedTeamKey = (project, team) => `${normalizeTeamText(project)}__${canonicalTeamName(team)}`;

const getTeamProjectKey = (inv = {}) => normalizedTeamKey(inv.projectName, inv.teamName);

// "Lũy kế đến nay" = lũy kế kỳ trước + lũy kế kỳ này
const getAccumulatedToDate = (inv = {}) => (parseFloat(inv.accumulatedAdvance) || 0) + (parseFloat(inv.preTaxValue) || 0);

// Mỗi tổ đội (theo công trình) lấy dòng mới nhất có lũy kế, không tính kỳ đang tạo.
const getLatestAccumulatedByTeam = (rows = [], excludePeriod = '') => {
    const latest = new Map();
    rows.forEach(row => {
        if (!normalizeKeyPart(row.teamName)) return;
        if (excludePeriod && row.payment_period === excludePeriod) return;
        if (getAccumulatedToDate(row) <= 0) return;
        const key = getTeamProjectKey(row);
        const current = latest.get(key);
        if (!current || new Date(row.created_at || 0).getTime() >= new Date(current.created_at || 0).getTime()) {
            latest.set(key, row);
        }
    });
    return latest;
};

const getPeriodOrder = (row = {}) => {
    const match = String(row.payment_period || '').match(/(\d{1,2})\/(\d{1,2})\/(\d{4})/);
    if (match) return Number(match[3]) * 10000 + Number(match[2]) * 100 + Number(match[1]);
    return Number(String(row.created_at || '').slice(0, 10).replace(/-/g, '')) || 0;
};

// Dòng chưa nhập "Lũy kế kỳ trước" thì lấy "Lũy kế đến nay" của kỳ gần nhất trước đó.
// Chỉ nối khi hiển thị; database chỉ đổi khi người dùng bấm lưu dòng đó.
const linkAccumulatedFromHistory = (rows = []) => {
    const byTeam = new Map();
    rows.forEach(row => {
        if (!normalizeKeyPart(row.teamName) || !row.payment_period) return;
        const key = getTeamProjectKey(row);
        if (!byTeam.has(key)) byTeam.set(key, []);
        byTeam.get(key).push(row);
    });

    const linked = new Map();
    byTeam.forEach(teamRows => {
        const sorted = [...teamRows].sort((a, b) =>
            getPeriodOrder(a) - getPeriodOrder(b) || String(a.created_at || '').localeCompare(String(b.created_at || '')));
        let carried = 0;      // lũy kế của các kỳ trước
        let latest = 0;       // lũy kế tính đến kỳ đang duyệt
        let currentOrder = null;
        sorted.forEach(row => {
            const order = getPeriodOrder(row);
            if (order !== currentOrder) {
                carried = latest;
                currentOrder = order;
            }
            let next = row;
            if (!(parseFloat(row.accumulatedAdvance) || 0) && carried > 0) {
                next = { ...row, accumulatedAdvance: carried };
                linked.set(row, next);
            }
            if (getAccumulatedToDate(next) > 0) latest = getAccumulatedToDate(next);
        });
    });

    return rows.map(row => linked.get(row) || row);
};

const isDkTeam = (name) => /^DK[ .\-_]/.test(normalizeTeamText(name));

// Các đội DK còn thiếu ở kỳ đang mở mới nhất, chỉ xét công trình đã có trong kỳ đó.
// Đội từng có trong bảng: lấy lũy kế kỳ gần nhất. Đội chưa từng có: cộng phí mã 622.
// Dòng trả về chỉ để hiển thị, chưa có trong database (is_derived).
// Kỳ hiện hành = kỳ chưa được Kế toán duyệt có ngày mới nhất.
const getCurrentOpenPeriod = (rows = []) => {
    const openRows = rows.filter(row => normalizeKeyPart(row.teamName) && row.payment_period && !row.accountant_approved && !row.is_completed);
    if (openRows.length === 0) return '';
    return openRows.reduce((best, row) => getPeriodOrder(row) > getPeriodOrder(best) ? row : best).payment_period;
};

// Đợt của kỳ mới nhất trong công trình (bỏ qua dòng chưa ghi đợt).
const getLatestTeamPhase = (rows = [], projectName = '') => {
    const project = normalizeTeamText(projectName);
    if (!project) return '';
    const withPhase = rows.filter(row => normalizeTeamText(row.projectName) === project && normalizeKeyPart(row.teamName) && String(row.phase || '').trim());
    if (withPhase.length === 0) return '';
    return withPhase.reduce((best, row) => {
        const diff = getPeriodOrder(row) - getPeriodOrder(best);
        if (diff !== 0) return diff > 0 ? row : best;
        return String(row.created_at || '') >= String(best.created_at || '') ? row : best;
    }).phase;
};

const buildMissingDkRows = (rows = [], transactions = []) => {
    const teamRows = rows.filter(row => normalizeKeyPart(row.teamName) && row.payment_period);
    const openRows = teamRows.filter(row => !row.accountant_approved && !row.is_completed);
    if (openRows.length === 0) return [];

    const latestOpen = openRows.reduce((best, row) => getPeriodOrder(row) > getPeriodOrder(best) ? row : best);
    const period = latestOpen.payment_period;
    const order = getPeriodOrder(latestOpen);
    const periodRows = openRows.filter(row => row.payment_period === period);
    const projectNames = new Map(periodRows.map(row => [normalizeTeamText(row.projectName), row.projectName]));
    const existing = new Set(teamRows.filter(row => row.payment_period === period).map(row => normalizedTeamKey(row.projectName, row.teamName)));
    const missing = new Map();

    const makeRow = (projectName, teamName, accumulatedAdvance, source = {}) => ({
        id: `auto_dk_${normalizedTeamKey(projectName, teamName)}`,
        projectName,
        teamName,
        payment_period: period,
        phase: '',
        note: '',
        preTaxValue: 0,
        vatAmount: 0,
        periodAdvance: 0,
        teamValue: 0,
        deductionAmount: 0,
        accumulatedAdvance,
        account_name: source.account_name || '',
        account_number: source.account_number || '',
        bank_name: source.bank_name || '',
        qs_approved: periodRows[0].qs_approved,
        is_derived: true
    });

    const history = [...teamRows].filter(row => getPeriodOrder(row) < order)
        .sort((a, b) => getPeriodOrder(a) - getPeriodOrder(b));
    history.forEach(row => {
        const key = normalizedTeamKey(row.projectName, row.teamName);
        const projectName = projectNames.get(normalizeTeamText(row.projectName));
        if (!projectName || existing.has(key) || !isDkTeam(row.teamName)) return;
        const total = getAccumulatedToDate(row) || missing.get(key)?.accumulatedAdvance || 0;
        missing.set(key, makeRow(projectName, row.teamName, total, row));
    });

    const fromHistory = new Set(missing.keys());
    transactions.forEach(t => {
        if (String(t.code || '').trim() !== '622' || !isDkTeam(t.recipient)) return;
        const key = normalizedTeamKey(t.project_name, t.recipient);
        const projectName = projectNames.get(normalizeTeamText(t.project_name));
        if (!projectName || existing.has(key) || fromHistory.has(key)) return;
        if (!missing.has(key)) missing.set(key, makeRow(projectName, canonicalTeamName(t.recipient), 0));
        missing.get(key).accumulatedAdvance += (Number(t.debit) || 0) - (Number(t.credit) || 0);
    });

    return Array.from(missing.values());
};

const getExpectedInvoiceStats = (rows = []) => {
    const safeRows = Array.isArray(rows) ? rows : [];
    return safeRows.reduce((stats, row) => {
        const hasTeamName = Boolean(String(row?.teamName || '').trim());
        const hasTeamValue = Number(row?.teamValue || 0) !== 0;
        const hasAdvance = Number(row?.accumulatedAdvance || 0) !== 0;
        if (hasTeamName || hasTeamValue || hasAdvance) stats.teamRows += 1;
        if (hasTeamValue) stats.nonzeroTeamRows += 1;
        stats.totalRows += 1;
        return stats;
    }, { totalRows: 0, teamRows: 0, nonzeroTeamRows: 0 });
};

const shouldBlockExpectedInvoiceOverwrite = (previousRows = [], nextRows = []) => {
    const previous = getExpectedInvoiceStats(previousRows);
    const next = getExpectedInvoiceStats(nextRows);

    // Chỉ chặn khi dữ liệu mới bị trống hoàn toàn một cách bất thường (ví dụ do lỗi kết nối)
    // trong khi dữ liệu cũ đang lưu trữ có nhiều hơn 10 dòng.
    const totalDropped = previous.totalRows >= 10 && next.totalRows === 0;

    return totalDropped;
};

const saveExpectedInvoiceBackup = (rows = [], reason = 'auto') => {
    if (typeof window === 'undefined' || !Array.isArray(rows) || rows.length === 0) return;

    try {
        const backups = JSON.parse(localStorage.getItem(EXPECTED_INVOICES_BACKUP_KEY) || '[]');
        const nextBackup = {
            id: `${Date.now()}_${reason}`,
            reason,
            created_at: new Date().toISOString(),
            stats: getExpectedInvoiceStats(rows),
            rows
        };

        const nextBackups = [nextBackup, ...backups];
        for (let keep = MAX_EXPECTED_INVOICE_BACKUPS; keep >= 3; keep -= 3) {
            try {
                localStorage.setItem(EXPECTED_INVOICES_BACKUP_KEY, JSON.stringify(nextBackups.slice(0, keep)));
                return;
            } catch (error) {
                if (keep <= 3) throw error;
            }
        }
    } catch (error) {
        console.warn('Không thể tạo backup expected_invoices:', error);
    }
};

const quarantineExpectedInvoices = (previousRows = [], nextRows = [], reason = 'suspicious_overwrite') => {
    if (typeof window === 'undefined') return;

    try {
        const quarantines = JSON.parse(localStorage.getItem(EXPECTED_INVOICES_QUARANTINE_KEY) || '[]');
        const record = {
            id: `${Date.now()}_${reason}`,
            reason,
            created_at: new Date().toISOString(),
            previousStats: getExpectedInvoiceStats(previousRows),
            nextStats: getExpectedInvoiceStats(nextRows),
            rows: nextRows
        };
        localStorage.setItem(EXPECTED_INVOICES_QUARANTINE_KEY, JSON.stringify([record, ...quarantines].slice(0, 10)));
    } catch (error) {
        console.warn('Không thể lưu quarantine expected_invoices:', error);
    }
};

const getInvoiceInfoFromIncomes = (incomes = [], projectName = '', phase = '') => {
    if (!projectName || !incomes || incomes.length === 0) {
        return { invoice_no: '', invoice_date: '', preTaxValue: 0, vatAmount: 0, postTaxValue: 0 };
    }
    
    const normProj = String(projectName || '').trim().toLowerCase();
    const normPhase = String(phase || '').trim().toLowerCase();
    
    const projIncs = incomes.filter(i => {
        const pName = String(i.project_name || '').trim().toLowerCase();
        const pPhase = String(i.phase || '').trim().toLowerCase();
        if (pName !== normProj) return false;
        if (normPhase && pPhase && pPhase !== normPhase) return false;
        return true;
    });
    
    const invoiceRows = projIncs.filter(isIncomeInvoiceRow);
    const explicitInvoiceRows = invoiceRows.filter(i => getIncomeInvoiceMeta(i).type_data === 'INCOME_INVOICE');
    const targetIncomes = explicitInvoiceRows.length > 0 ? explicitInvoiceRows : (invoiceRows.length > 0 ? invoiceRows : projIncs);
    const sortedIncomes = [...targetIncomes].sort((a, b) => {
        const metaA = getIncomeInvoiceMeta(a);
        const metaB = getIncomeInvoiceMeta(b);
        const dateA = getComparableDateValue(metaA.invoice_date);
        const dateB = getComparableDateValue(metaB.invoice_date);
        if (dateA || dateB) return dateB.localeCompare(dateA);
        return new Date(b.date || 0) - new Date(a.date || 0);
    });
    
    let invoice_no = '';
    let invoice_date = '';
    let preTaxValue = 0;
    let vatAmount = 0;
    let postTaxValue = 0;

    if (sortedIncomes.length > 0) {
        preTaxValue = Number(sortedIncomes[0].amount) || 0;
        vatAmount = Number(sortedIncomes[0].vat_amount) || 0;
        postTaxValue = Number(sortedIncomes[0].post_tax_amount) || 0;
    }
    
    for (const inv of sortedIncomes) {
        if (inv.note) {
            try {
                const parsed = JSON.parse(inv.note);
                if (parsed && typeof parsed === 'object') {
                    if (!invoice_no && parsed.invoice_no) {
                        invoice_no = parsed.invoice_no;
                    }
                    if (parsed.invoice_date) {
                        invoice_date = parsed.invoice_date;
                    }
                }
            } catch (e) {}
        }
    }
    return { invoice_no, invoice_date, preTaxValue, vatAmount, postTaxValue };
};

const getIncomeInvoiceMeta = (income = {}) => {
    let invoice_no = income.invoice_no || '';
    let invoice_date = income.invoice_date || '';
    let type_data = income.type_data || '';

    if (income.note) {
        try {
            const parsed = JSON.parse(income.note);
            if (parsed && typeof parsed === 'object') {
                invoice_no = parsed.invoice_no || invoice_no;
                invoice_date = parsed.invoice_date || invoice_date;
                type_data = parsed.type_data || type_data;
            }
        } catch (e) {}
    }

    return {
        invoice_no,
        invoice_date,
        type_data
    };
};

const isIncomeInvoiceRow = (income = {}) => {
    if (!income) return false;
    let typeData = income.type_data || '';
    let hasInvoiceNote = false;

    if (income.note) {
        try {
            const parsed = JSON.parse(income.note);
            if (parsed && typeof parsed === 'object') {
                if (parsed.type_data) typeData = parsed.type_data;
                // A receipt may carry its invoice number as a reference. It is still a
                // real receipt unless it is explicitly declared as an invoice row.
                if (parsed.is_offset || parsed.is_advance || parsed.is_gtbl || parsed.is_settlement) {
                    hasInvoiceNote = true;
                }
            }
        } catch (e) {}
    }

    if (typeData === 'INCOME_REAL') return false;
    if (typeData === 'INCOME_INVOICE') return true;

    return (Number(income.post_tax_amount) || 0) > 0 || (Number(income.amount) || 0) > 0 || hasInvoiceNote;
};

const formatInvoiceDateForDisplay = (dateValue) => {
    if (!dateValue) return '-';
    const value = String(dateValue).trim();
    const isoMatch = value.match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (isoMatch) return `${isoMatch[3]}/${isoMatch[2]}/${isoMatch[1]}`;
    return value;
};

const formatInvoiceDateForInput = (dateValue) => {
    const displayValue = formatInvoiceDateForDisplay(dateValue);
    return displayValue === '-' ? '' : displayValue;
};

const normalizeDateTextInput = (value = '') => {
    const digits = String(value).replace(/\D/g, '').slice(0, 8);
    if (digits.length <= 2) return digits;
    if (digits.length <= 4) return `${digits.slice(0, 2)}/${digits.slice(2)}`;
    return `${digits.slice(0, 2)}/${digits.slice(2, 4)}/${digits.slice(4)}`;
};

const parseDateDisplayToIso = (value = '') => {
    const match = String(value).match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
    if (!match) return '';
    const [, day, month, year] = match;
    return `${year}-${month}-${day}`;
};

const getInvoiceScheduleMonth = (inv = {}) => {
    const invoiceDateMonth = getMonthFromDateValue(inv.invoice_date);
    if (invoiceDateMonth) return invoiceDateMonth;
    return normalizeMonthValue(inv.invoice_month || '');
};

const getIncomeScanMonth = (income = {}) => {
    const meta = getIncomeInvoiceMeta(income);
    return getMonthFromDateValue(meta.invoice_date) || getMonthFromDateValue(income.date);
};

const hasExpectedInvoiceNo = (inv = {}, incomes = []) => {
    if (inv.invoice_no && String(inv.invoice_no).trim()) return true;
    if (incomes && incomes.length > 0) {
        const info = getInvoiceInfoFromIncomes(incomes, inv.projectName, inv.phase);
        if (info.invoice_no && String(info.invoice_no).trim()) return true;
    }
    return false;
};

const getInvoiceNoSortValue = (invoiceNo = '') => {
    const value = String(invoiceNo || '').trim();
    const numeric = value.match(/\d+/g)?.join('');
    if (numeric) return Number(numeric);
    return Number.POSITIVE_INFINITY;
};

const formatInvoiceFormNumber = (value) => {
    const numberValue = Number(value) || 0;
    return numberValue ? numberValue.toLocaleString('en-US') : '';
};

const getProjectInvoicePhases = (incomes = [], projectName = '') => {
    const normProjectName = String(projectName || '').trim().toLowerCase();
    if (!normProjectName) return [];
    return [...new Set(incomes
        .filter(i => String(i.project_name || '').trim().toLowerCase() === normProjectName && i.phase && isIncomeInvoiceRow(i))
        .map(i => i.phase))]
        .sort();
};

const buildInvoiceFormPatch = (incomes = [], projectName = '', phase = '') => {
    if (!projectName || !phase) {
        return { preTaxValue: '', vatAmount: '', postTaxValue: '', invoice_no: '', invoice_date: '', display_invoice_date: '' };
    }

    const info = getInvoiceInfoFromIncomes(incomes, projectName, phase);
    return {
        preTaxValue: formatInvoiceFormNumber(info.preTaxValue),
        vatAmount: formatInvoiceFormNumber(info.vatAmount),
        postTaxValue: formatInvoiceFormNumber(info.postTaxValue),
        invoice_no: info.invoice_no || '',
        invoice_date: info.invoice_date || '',
        display_invoice_date: formatInvoiceDateForInput(info.invoice_date)
    };
};

export default function ExpectedInvoices({ projects, projectDetails, currentUser, incomes = [], transactions = [], handleCopyTable, exportTableToExcel, onAddTransaction, showToast, onNavigateToProject, usersList = [], deleteRequests = [], refreshData }) {
    const adminPassword = usersList?.find(u => u.role?.toUpperCase() === 'ADMIN' || u.username?.toLowerCase() === 'admin')?.password || '123456';
    const [invoices, setInvoices] = useState([]);
    const [isLoaded, setIsLoaded] = useState(false);
    const [isFormOpen, setIsFormOpen] = useState(false);
    const [editingId, setEditingId] = useState(null);
    const [searchTerm, setSearchTerm] = useState('');
    const [confirmDeleteId, setConfirmDeleteId] = useState(null);
    const [requestDeleteInvoice, setRequestDeleteInvoice] = useState(null);
    const [isDeleteAllConfirmOpen, setIsDeleteAllConfirmOpen] = useState(false);
    const [collapsedGroups, setCollapsedGroups] = useState({});
    const [editingDueDateId, setEditingDueDateId] = useState(null);
    const [editingDueDateVal, setEditingDueDateVal] = useState('');
    const [deletePeriodState, setDeletePeriodState] = useState({ isOpen: false, periodName: '', periodInvoices: [], password: '', error: '' });
    const [isBulkAddModalOpen, setIsBulkAddModalOpen] = useState(false);
    const [bulkAddMonth, setBulkAddMonth] = useState('');
    const [activeSubTab, setActiveSubTab] = useState('customer_debt');
    const [filterInvoiceMonth, setFilterInvoiceMonth] = useState('');
    const [uploadingPdfId, setUploadingPdfId] = useState(null);
    const [uploadingProjectPdfKey, setUploadingProjectPdfKey] = useState(null);
    const [confirmDeletePdf, setConfirmDeletePdf] = useState(null);
    const [confirmDeleteProjectPdf, setConfirmDeleteProjectPdf] = useState(null);
    const [tableZoom, setTableZoom] = useState(1);
    const [hideZeroRowsOnPrint, setHideZeroRowsOnPrint] = useState(true);
    const [hideUnissuedCustomerDebtRowsOnPrint, setHideUnissuedCustomerDebtRowsOnPrint] = useState(false);
    const [customerDebtVisibleColumns, setCustomerDebtVisibleColumns] = useState(() => {
        if (typeof window === 'undefined') return DEFAULT_CUSTOMER_DEBT_VISIBLE_COLUMNS;
        try {
            const saved = localStorage.getItem(CUSTOMER_DEBT_COLUMN_STORAGE_KEY);
            return saved ? { ...DEFAULT_CUSTOMER_DEBT_VISIBLE_COLUMNS, ...JSON.parse(saved) } : DEFAULT_CUSTOMER_DEBT_VISIBLE_COLUMNS;
        } catch(e) {
            return DEFAULT_CUSTOMER_DEBT_VISIBLE_COLUMNS;
        }
    });
    const [hideZeroVolumeTeamsView, setHideZeroVolumeTeamsView] = useState(() => {
        if (typeof window === 'undefined') return false;
        try {
            return localStorage.getItem('cbpro_hide_zero_volume_teams') === 'true';
        } catch(e) {
            return false;
        }
    });
    const [hiddenProjects, setHiddenProjects] = useState(() => {
        if (typeof window === 'undefined') return [];
        try {
            return JSON.parse(localStorage.getItem('cbpro_hidden_projects') || '[]');
        } catch(e) {
            return [];
        }
    });
    const [showHiddenProjectsView, setShowHiddenProjectsView] = useState(false);

    const toggleProjectVisibility = (projectName) => {
        setHiddenProjects(prev => {
            let next;
            if (prev.includes(projectName)) {
                next = prev.filter(p => p !== projectName);
            } else {
                next = [...prev, projectName];
            }
            try { localStorage.setItem('cbpro_hidden_projects', JSON.stringify(next)); } catch(e) {}
            return next;
        });
    };
    const [formData, setFormData] = useState({
        projectName: '',
        preTaxValue: '',
        vatAmount: '',
        postTaxValue: '',
        teamValue: '',
        accumulatedAdvance: '',
        teamName: '',
        phase: '',
        note: '',
        payment_period: '',
        account_name: '',
        account_number: '',
        bank_name: '',
        deductionAmount: '',
        invoice_month: getCurrentMonthValue(),
        invoice_no: '',
        invoice_date: '',
        display_invoice_date: ''
    });
    const [confirmPeriodAction, setConfirmPeriodAction] = useState(null);
    const [editingPeriodName, setEditingPeriodName] = useState(null);
    const [newPeriodName, setNewPeriodName] = useState('');
    const [renameError, setRenameError] = useState('');

    const [isClonePeriodModalOpen, setIsClonePeriodModalOpen] = useState(false);
    const [cloneSourcePeriod, setCloneSourcePeriod] = useState(ALL_ACCUMULATED_TEAMS);
    const [cloneTargetPeriod, setCloneTargetPeriod] = useState('');

    const [isAdvanceModalOpen, setIsAdvanceModalOpen] = useState(false);
    const [advanceData, setAdvanceData] = useState(null);

    const [teamInfoList, setTeamInfoList] = useState([]);
    const [isTeamInfoFormOpen, setIsTeamInfoFormOpen] = useState(false);
    const [teamInfoForm, setTeamInfoForm] = useState({
        team_name: '',
        account_name: '',
        account_number: '',
        bank_name: ''
    });
    const [isCustomTeamInfoName, setIsCustomTeamInfoName] = useState(false);
    const [confirmDeleteTeamInfoId, setConfirmDeleteTeamInfoId] = useState(null);

    const allProjectTeamNames = useMemo(() => {
        const names = new Set();
        if (transactions && transactions.length > 0) {
            transactions.forEach(t => {
                if (t.recipient) names.add(t.recipient.trim());
            });
        }
        if (invoices && invoices.length > 0) {
            invoices.forEach(i => {
                if (i.teamName) names.add(i.teamName.trim());
            });
        }
        return [...names].filter(Boolean).sort();
    }, [transactions, invoices]);

    const fetchTeamInfo = async () => {
        try {
            const { data, error } = await supabase.from('team_info').select('*').order('team_name', { ascending: true });
            if (error) throw error;
            setTeamInfoList(data || []);
        } catch (err) {
            console.warn('Lỗi khi lấy thông tin tổ đội từ database, fallback sang localStorage:', err);
            const saved = localStorage.getItem('system_team_info');
            setTeamInfoList(saved ? JSON.parse(saved) : []);
        }
    };

    const handleSaveTeamInfo = async (e) => {
        if (e) e.preventDefault();
        
        if (!teamInfoForm.team_name) {
            showToast?.('Vui lòng chọn hoặc nhập tên tổ đội!', 'error');
            return;
        }

        setIsLoaded(false);
        try {
            const payload = {
                team_name: teamInfoForm.team_name.trim(),
                account_name: teamInfoForm.account_name.trim(),
                account_number: teamInfoForm.account_number.trim(),
                bank_name: teamInfoForm.bank_name.trim()
            };

            if (editingId) {
                const { error } = await supabase
                    .from('team_info')
                    .update(payload)
                    .eq('id', editingId);

                if (error) throw error;

                // Propagate updates to all matching expected invoices
                try {
                    await supabase
                        .from('expected_invoices')
                        .update({
                            account_name: payload.account_name,
                            account_number: payload.account_number,
                            bank_name: payload.bank_name
                        })
                        .eq('teamName', payload.team_name);
                    
                    setInvoices(prev => prev.map(inv => {
                        if (inv.teamName && inv.teamName.toLowerCase() === payload.team_name.toLowerCase()) {
                            return {
                                ...inv,
                                account_name: payload.account_name,
                                account_number: payload.account_number,
                                bank_name: payload.bank_name
                            };
                        }
                        return inv;
                    }));
                } catch (e) {
                    console.warn('Failed to propagate bank info to expected invoices:', e);
                }

                showToast?.('Cập nhật thông tin tổ đội thành công!', 'success');
            } else {
                const dup = teamInfoList.find(t => t.team_name.toLowerCase() === payload.team_name.toLowerCase());
                if (dup) {
                    showToast?.('Tổ đội này đã tồn tại thông tin tài khoản!', 'error');
                    setIsLoaded(true);
                    return;
                }

                const { error } = await supabase
                    .from('team_info')
                    .insert([payload]);

                if (error) throw error;
                showToast?.('Thêm thông tin tổ đội thành công!', 'success');
            }

            setEditingId(null);
            setIsTeamInfoFormOpen(false);
            setTeamInfoForm({ team_name: '', account_name: '', account_number: '', bank_name: '' });
            fetchTeamInfo();
        } catch (err) {
            console.error('Error saving team info:', err);
            let localList = [...teamInfoList];
            const payload = {
                team_name: teamInfoForm.team_name.trim(),
                account_name: teamInfoForm.account_name.trim(),
                account_number: teamInfoForm.account_number.trim(),
                bank_name: teamInfoForm.bank_name.trim()
            };

            if (editingId) {
                localList = localList.map(t => String(t.id) === String(editingId) ? { ...t, ...payload } : t);
            } else {
                const newId = `local_${Date.now()}`;
                localList.push({ id: newId, ...payload });
            }
            setTeamInfoList(localList);
            localStorage.setItem('system_team_info', JSON.stringify(localList));
            
            setEditingId(null);
            setIsTeamInfoFormOpen(false);
            setTeamInfoForm({ team_name: '', account_name: '', account_number: '', bank_name: '' });
            showToast?.('Đã lưu thông tin tổ đội (Local)!', 'success');
        } finally {
            setIsLoaded(true);
        }
    };

    const handleDeleteTeamInfo = async (id) => {
        setIsLoaded(false);
        try {
            if (!id.toString().startsWith('local_')) {
                const { error } = await supabase
                    .from('team_info')
                    .delete()
                    .eq('id', id);
                if (error) throw error;
            }
            
            const newValues = teamInfoList.filter(t => t.id !== id);
            setTeamInfoList(newValues);
            localStorage.setItem('system_team_info', JSON.stringify(newValues));
            showToast?.('Đã xóa thông tin tổ đội!', 'success');
        } catch (err) {
            console.error('Error deleting team info:', err);
            showToast?.('Lỗi khi xóa thông tin tổ đội!', 'error');
        } finally {
            setIsLoaded(true);
            setConfirmDeleteTeamInfoId(null);
        }
    };

    const syncExpectedInvoiceBankInfoToTeamInfo = async (teamName, accountName, accountNumber, bankName) => {
        if (!teamName || (!accountName && !accountNumber && !bankName)) return;
        
        try {
            const existing = teamInfoList.find(t => t.team_name.toLowerCase() === teamName.toLowerCase());
            const payload = {
                team_name: teamName.trim(),
                account_name: (accountName || '').trim(),
                account_number: (accountNumber || '').trim(),
                bank_name: (bankName || '').trim()
            };

            if (existing) {
                const hasChanges = 
                    (payload.account_name && payload.account_name !== existing.account_name) ||
                    (payload.account_number && payload.account_number !== existing.account_number) ||
                    (payload.bank_name && payload.bank_name !== existing.bank_name);
                
                if (hasChanges) {
                    await supabase
                        .from('team_info')
                        .update(payload)
                        .eq('id', existing.id);
                    fetchTeamInfo();
                }
            } else {
                await supabase
                    .from('team_info')
                    .insert([payload]);
                fetchTeamInfo();
            }
        } catch (e) {
            console.warn('Không thể tự động đồng bộ thông tin tài khoản tổ đội sang team_info table:', e);
            let localList = [...teamInfoList];
            const existing = localList.find(t => t.team_name.toLowerCase() === teamName.toLowerCase());
            const payload = {
                team_name: teamName.trim(),
                account_name: (accountName || '').trim(),
                account_number: (accountNumber || '').trim(),
                bank_name: (bankName || '').trim()
            };

            if (existing) {
                localList = localList.map(t => t.team_name.toLowerCase() === teamName.toLowerCase() ? { ...t, ...payload } : t);
            } else {
                localList.push({ id: `local_${Date.now()}`, ...payload });
            }
            setTeamInfoList(localList);
            localStorage.setItem('system_team_info', JSON.stringify(localList));
        }
    };

    useEffect(() => {
        if (isLoaded && invoices.length > 0 && teamInfoList.length > 0) {
            const list = teamInfoList;
            const missingTeams = [];
            invoices.forEach(inv => {
                if (!inv.teamName) return;
                const exists = list.some(t => t.team_name.toLowerCase() === inv.teamName.toLowerCase());
                if (!exists) {
                    const alreadyAdded = missingTeams.some(t => t.team_name.toLowerCase() === inv.teamName.toLowerCase());
                    if (!alreadyAdded) {
                        missingTeams.push({
                            team_name: inv.teamName.trim(),
                            account_name: (inv.account_name || '').trim(),
                            account_number: (inv.account_number || '').trim(),
                            bank_name: (inv.bank_name || '').trim()
                        });
                    }
                }
            });

            if (missingTeams.length > 0) {
                const autoSync = async () => {
                    let updated = false;
                    for (const team of missingTeams) {
                        try {
                            const { error } = await supabase.from('team_info').insert([team]);
                            if (!error) updated = true;
                        } catch (e) {
                            console.warn('Lỗi khi chèn tự động tổ đội:', e);
                        }
                    }
                    if (updated) {
                        fetchTeamInfo();
                    }
                };
                autoSync();
            }
        }
    }, [invoices, isLoaded, teamInfoList]);

    const handleManualSyncTeamInfo = async () => {
        setIsLoaded(false);
        try {
            const list = teamInfoList;
            const syncedTeams = [];
            
            invoices.forEach(inv => {
                if (!inv.teamName) return;
                const existing = list.find(t => t.team_name.toLowerCase() === inv.teamName.toLowerCase());
                
                const payload = {
                    team_name: inv.teamName.trim(),
                    account_name: (inv.account_name || '').trim(),
                    account_number: (inv.account_number || '').trim(),
                    bank_name: (inv.bank_name || '').trim()
                };

                const alreadyInSyncList = syncedTeams.some(t => t.team_name.toLowerCase() === inv.teamName.toLowerCase());
                if (!alreadyInSyncList) {
                    if (!existing) {
                        syncedTeams.push({ action: 'insert', payload });
                    } else {
                        const hasChanges = 
                            (payload.account_name && payload.account_name !== existing.account_name) ||
                            (payload.account_number && payload.account_number !== existing.account_number) ||
                            (payload.bank_name && payload.bank_name !== existing.bank_name);
                        if (hasChanges) {
                            syncedTeams.push({ action: 'update', id: existing.id, payload });
                        }
                    }
                }
            });

            if (syncedTeams.length === 0) {
                showToast?.('Thông tin tài khoản của các tổ đội đã được đồng bộ đầy đủ!', 'info');
                setIsLoaded(true);
                return;
            }

            let count = 0;
            for (const item of syncedTeams) {
                try {
                    if (item.action === 'insert') {
                        const { error } = await supabase.from('team_info').insert([item.payload]);
                        if (!error) count++;
                    } else {
                        const { error } = await supabase.from('team_info').update(item.payload).eq('id', item.id);
                        if (!error) count++;
                    }
                } catch (e) {
                    console.warn('Lỗi khi đồng bộ tổ đội:', e);
                }
            }

            await fetchTeamInfo();
            showToast?.(`Đã đồng bộ thành công ${count} tổ đội từ Giá Trị Tổ Đội!`, 'success');
        } catch (err) {
            console.error(err);
            showToast?.('Lỗi xảy ra trong quá trình đồng bộ!', 'error');
        } finally {
            setIsLoaded(true);
        }
    };

    const getProjectsForTeam = (teamName) => {
        if (!teamName) return '-';
        const projectSet = new Set();
        
        if (invoices && invoices.length > 0) {
            invoices.forEach(i => {
                if (i.teamName && i.teamName.toLowerCase() === teamName.toLowerCase() && i.projectName) {
                    projectSet.add(i.projectName);
                }
            });
        }
        
        if (transactions && transactions.length > 0) {
            transactions.forEach(t => {
                if (t.recipient && t.recipient.toLowerCase() === teamName.toLowerCase() && t.project_name) {
                    projectSet.add(t.project_name);
                }
            });
        }

        const projectList = [...projectSet].filter(Boolean).sort();
        if (projectList.length === 0) return '-';
        return projectList.join(', ');
    };

    const processedTeamList = useMemo(() => {
        return teamInfoList
            .map(t => {
                const projectsStr = getProjectsForTeam(t.team_name);
                let projectsCount = 0;
                if (projectsStr && projectsStr !== '-') {
                    projectsCount = projectsStr.split(',').map(p => p.trim()).filter(Boolean).length;
                }
                
                let category = 2;
                if (projectsCount === 1) {
                    category = 0;
                } else if (projectsCount > 1) {
                    category = 1;
                }
                
                return {
                    ...t,
                    projectsStr,
                    projectsCount,
                    category
                };
            })
            .filter(t => !searchTerm || t.team_name.toLowerCase().includes(searchTerm.toLowerCase()) || t.projectsStr.toLowerCase().includes(searchTerm.toLowerCase()))
            .sort((a, b) => {
                if (a.category !== b.category) {
                    return a.category - b.category;
                }
                if (a.category === 0 || a.category === 1) {
                    const projCompare = a.projectsStr.localeCompare(b.projectsStr, 'vi', { sensitivity: 'base' });
                    if (projCompare !== 0) return projCompare;
                }
                return a.team_name.localeCompare(b.team_name, 'vi', { sensitivity: 'base' });
            });
    }, [teamInfoList, invoices, transactions, searchTerm]);

    const [collapsedPhases, setCollapsedPhases] = useState({});
    const [collapsedProjects, setCollapsedProjects] = useState({});
    const [isConfirmTransferModalOpen, setIsConfirmTransferModalOpen] = useState(false);
    const [transferInvoice, setTransferInvoice] = useState(null);
    const [transferNote, setTransferNote] = useState('');

    const [filterProject, setFilterProject] = useState('');
    const [filterPhase, setFilterPhase] = useState('');
    const [isCustomPhase, setIsCustomPhase] = useState(false);
    const [isCustomTeamName, setIsCustomTeamName] = useState(false);
    const [isCustomPeriod, setIsCustomPeriod] = useState(false);

    const isSupabaseUuid = (id) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(String(id || ''));

    const moveExpectedInvoicesToTrash = async (records = []) => {
        const validRecords = records.filter(Boolean);
        if (validRecords.length === 0) return;
        const trashRecords = validRecords.map(record => ({
            original_table: 'expected_invoices',
            record_data: JSON.stringify(record),
            deleted_by: currentUser?.username || 'unknown',
            deleted_at: new Date().toISOString()
        }));

        try {
            const { error } = await supabase.from('trash_bin').insert(trashRecords);
            if (error) throw error;
        } catch(e) {
            try {
                const saved = localStorage.getItem('system_trash_bin');
                const parsed = saved ? JSON.parse(saved) : [];
                trashRecords.forEach((tr, idx) => parsed.unshift({ ...tr, id: `local_${Date.now()}_${idx}` }));
                localStorage.setItem('system_trash_bin', JSON.stringify(parsed));
            } catch (storageErr) {}
        }
    };

    const linkedInvoices = useMemo(() => linkAccumulatedFromHistory(invoices), [invoices]);
    const missingDkRows = useMemo(() => buildMissingDkRows(linkedInvoices, transactions), [linkedInvoices, transactions]);

    const availableTeamNames = useMemo(() => {
        if (!formData.projectName) return [];
        const recipients = new Set();
        if (transactions && transactions.length > 0) {
            transactions.filter(t => t.project_name === formData.projectName && t.recipient).forEach(t => recipients.add(t.recipient));
        }
        if (invoices && invoices.length > 0) {
            invoices.filter(i => i.projectName === formData.projectName && i.teamName).forEach(i => recipients.add(i.teamName));
        }
        if (teamInfoList && teamInfoList.length > 0) {
            teamInfoList.filter(t => t.team_name).forEach(t => recipients.add(t.team_name));
        }
        return [...recipients].sort();
    }, [formData.projectName, transactions, invoices, teamInfoList]);

    const availableFormPhases = useMemo(() => {
        if (!formData.projectName || !incomes || incomes.length === 0) return [];
        return getProjectInvoicePhases(incomes, formData.projectName);
    }, [formData.projectName, incomes]);

    const availableInvoiceMonths = useMemo(() => {
        const months = new Set();
        invoices.forEach(inv => {
            const info = getInvoiceInfoFromIncomes(incomes, inv.projectName, inv.phase);
            const monthValue = getInvoiceScheduleMonth(inv, info);
            if (monthValue) months.add(monthValue);
        });
        incomes.forEach(inc => {
            if (!isIncomeInvoiceRow(inc)) return;
            const monthValue = getIncomeScanMonth(inc);
            if (monthValue) months.add(monthValue);
        });
        return Array.from(months).sort();
    }, [invoices, incomes]);

    const allExistingPeriods = useMemo(() => {
        const periods = new Set();
        invoices.forEach(i => {
            if (i.payment_period) {
                periods.add(i.payment_period);
            }
        });
        if (formData?.payment_period) {
            periods.add(formData.payment_period);
        }
        return Array.from(periods).sort();
    }, [invoices, formData.payment_period]);

    const allPeriods = useMemo(() => {
        const periodMap = new Map();
        invoices.forEach(i => {
            if (i.payment_period) {
                const period = i.payment_period;
                const isClosed = i.is_completed || i.is_closed || i.accountant_approved;
                if (!periodMap.has(period)) {
                    periodMap.set(period, isClosed);
                } else {
                    if (!isClosed) {
                        periodMap.set(period, false);
                    }
                }
            }
        });

        const activePeriods = [];
        periodMap.forEach((isClosed, period) => {
            if (!isClosed) {
                activePeriods.push(period);
            }
        });

        if (formData?.payment_period && !activePeriods.includes(formData.payment_period)) {
            activePeriods.push(formData.payment_period);
        }

        return activePeriods.sort();
    }, [invoices, formData.payment_period]);

    useEffect(() => {
        try {
            localStorage.setItem(CUSTOMER_DEBT_COLUMN_STORAGE_KEY, JSON.stringify(customerDebtVisibleColumns));
        } catch(e) {}
    }, [customerDebtVisibleColumns]);

    async function fetchInvoices() {
        try {
            const { data: dbData, error } = await supabase
                .from('expected_invoices')
                .select('*')
                .order('created_at', { ascending: true });
            
            if (error) throw error;
            
            // Lấy dữ liệu từ localStorage để đồng bộ (nếu có)
            const saved = localStorage.getItem(EXPECTED_INVOICES_STORAGE_KEY);
            let localInvoices = [];
            if (saved) {
                try {
                    localInvoices = JSON.parse(saved) || [];
                } catch (e) {}
            }

            localInvoices = dedupeExpectedInvoices(localInvoices);

            const dbDataNonNull = dbData || [];
            const normalizedDbData = dedupeExpectedInvoices(dbDataNonNull);
            const syncedAccountRows = await syncLocalTeamAccountInfoToSupabase(normalizedDbData, localInvoices);
            if (syncedAccountRows > 0) {
                showToast?.(`Da dong bo ${syncedAccountRows} dong STK/Ten TK len du lieu chung.`, 'success');
            }

            // Supabase is the source of truth. Local rows are only a browser backup
            // for total fetch failure, never merged into a successful DB response.
            setInvoices(normalizedDbData);
            return;
        } catch (error) {
            console.warn('Supabase fetch failed. Falling back to localStorage.', error);
            const saved = localStorage.getItem(EXPECTED_INVOICES_STORAGE_KEY);
            if (saved) {
                try {
                    setInvoices(dedupeExpectedInvoices(JSON.parse(saved)));
                } catch (e) {
                    console.error('Error parsing expected invoices', e);
                }
            }
        } finally {
            setIsLoaded(true);
        }
    }

    useEffect(() => {
        const timer = setTimeout(() => {
            fetchInvoices();
            fetchTeamInfo();
        }, 0);
        return () => clearTimeout(timer);
    }, []);

    function loadFromLocal() {
        const saved = localStorage.getItem(EXPECTED_INVOICES_STORAGE_KEY);
        if (saved) {
            try {
                setInvoices(JSON.parse(saved));
            } catch (e) {
                console.error('Error parsing expected invoices', e);
            }
        }
    }

    useEffect(() => {
        if (isLoaded) {
            const saved = localStorage.getItem(EXPECTED_INVOICES_STORAGE_KEY);
            let previousInvoices = [];
            if (saved) {
                try {
                    previousInvoices = JSON.parse(saved) || [];
                } catch (e) {}
            }

            const normalizedInvoices = dedupeExpectedInvoices(invoices);
            if (shouldBlockExpectedInvoiceOverwrite(previousInvoices, normalizedInvoices)) {
                quarantineExpectedInvoices(previousInvoices, normalizedInvoices);
                showToast?.('Đã chặn ghi đè dữ liệu tổ đội bất thường. Bản cũ vẫn được giữ an toàn.', 'error');
                return;
            }

            saveExpectedInvoiceBackup(previousInvoices, 'before_local_save');
            try {
                localStorage.setItem(EXPECTED_INVOICES_STORAGE_KEY, JSON.stringify(normalizedInvoices));
            } catch (error) {
                console.warn('Không thể lưu expected_invoices vào localStorage (có thể do vượt quá quota):', error);
            }
        }
    }, [invoices, isLoaded]);

    const handleFormChange = (e) => {
        const { name, value } = e.target;
        if (activeSubTab === 'invoice' && name === 'projectName') {
            const phases = getProjectInvoicePhases(incomes, value);
            const nextPhase = phases.includes(formData.phase) ? formData.phase : (phases[0] || '');
            setIsCustomPhase(false);
            setFormData(prev => ({
                ...prev,
                projectName: value,
                phase: nextPhase,
                ...buildInvoiceFormPatch(incomes, value, nextPhase)
            }));
            return;
        }
        if (activeSubTab === 'team' && name === 'projectName') {
            // Đợt mặc định = đợt của kỳ mới nhất trong công trình
            const latestPhase = getLatestTeamPhase(invoices, value);
            setFormData(prev => ({ ...prev, projectName: value, phase: latestPhase || prev.phase }));
            return;
        }
        setFormData(prev => ({ ...prev, [name]: value }));
    };

    const handleNumberChange = (e) => {
        const { name, value } = e.target;
        const val = parseVietnameseNumber(value);
        setFormData(prev => ({ ...prev, [name]: val }));
    };

    const handleSave = async (e) => {
        e.preventDefault();
        
        const preTax = parseFloat(parseVietnameseNumber(formData.preTaxValue)) || 0;
        const vat = parseFloat(parseVietnameseNumber(formData.vatAmount)) || 0;
        const postTax = parseFloat(parseVietnameseNumber(formData.postTaxValue)) || 0;
        const teamVal = parseFloat(parseVietnameseNumber(formData.teamValue)) || 0;
        const accAdv = parseFloat(parseVietnameseNumber(formData.accumulatedAdvance)) || 0;
        const periodAdv = parseFloat(parseVietnameseNumber(formData.periodAdvance)) || 0;
        const normalizedInvoiceMonth = normalizeMonthValue(formData.invoice_month) || getCurrentMonthValue();

        const buildRecord = () => ({
            projectName: formData.projectName,
            preTaxValue: preTax,
            vatAmount: (activeSubTab === 'team' || activeSubTab === 'history_team') ? periodAdv : vat,
            postTaxValue: postTax,
            teamValue: teamVal,
            accumulatedAdvance: accAdv,
            teamName: formData.teamName || '',
            phase: formData.phase,
            note: formData.note,
            payment_period: formData.payment_period,
            account_name: formData.account_name,
            account_number: formData.account_number,
            bank_name: formData.bank_name,
            deductionAmount: formData.deductionAmount ? parseInt(formData.deductionAmount.toString().replace(/\D/g, '')) : 0,
            invoice_month: getMonthFromDateValue(formData.invoice_date) || normalizedInvoiceMonth,
            invoice_no: formData.invoice_no || '',
            invoice_date: formData.invoice_date || null
        });

        if (activeSubTab === 'team') {
            const teamExistsInProject = invoices.some(i => 
                String(i.id) !== String(editingId) &&
                i.projectName === formData.projectName && 
                (i.phase || '') === (formData.phase || '') &&
                (i.payment_period || '') === (formData.payment_period || '') &&
                i.teamName && 
                i.teamName.trim().toLowerCase() === (formData.teamName || '').trim().toLowerCase()
            );
            if (teamExistsInProject) {
                const errMsg = `Tổ đội "${formData.teamName}" đã tồn tại trong đợt ${formData.phase || ''} (${formData.payment_period || ''}) của công trình "${formData.projectName}"! Không thể tạo trùng lặp.`;
                if (showToast) showToast(errMsg, 'error');
                else alert(errMsg);
                return;
            }
        }

        try {
            if (editingId) {
                const updatedRecord = buildRecord();
                const { data, error } = await supabase
                    .from('expected_invoices')
                    .update(updatedRecord)
                    .eq('id', editingId)
                    .select();

                if (error) {
                    console.error('Supabase update failed:', error);
                    if (showToast) showToast('Chua luu duoc len du lieu chung. Vui long thu lai hoac bao admin kiem tra ket noi.', 'error');
                    else alert('Chua luu duoc len du lieu chung. Vui long thu lai hoac bao admin kiem tra ket noi.');
                    return;
                }

                const updatedItem = (data && data.length > 0) ? { ...data[0] } : { id: editingId, ...updatedRecord };
                if (updatedItem.teamName || activeSubTab === 'team' || activeSubTab === 'history_team') {
                    updatedItem.periodAdvance = updatedItem.vatAmount;
                }
                setInvoices(prev => prev.map(inv => 
                    String(inv.id) === String(editingId) ? { ...inv, ...updatedItem } : inv
                ));
            } else {
                const newRecord = buildRecord();
                const existingDuplicate = invoices.find(inv => getExpectedInvoiceKey(inv) === getExpectedInvoiceKey(newRecord));

                if (existingDuplicate?.id) {
                    if (showToast) showToast(`Đợt ${newRecord.phase || ''} của công trình ${newRecord.projectName || ''} trong tháng ${formatMonthLabel(newRecord.invoice_month)} đã tồn tại!`, 'error');
                    else alert(`Đợt ${newRecord.phase || ''} của công trình ${newRecord.projectName || ''} trong tháng ${formatMonthLabel(newRecord.invoice_month)} đã tồn tại!`);
                    return;
                } else {
                    const { data, error } = await supabase
                        .from('expected_invoices')
                        .insert([newRecord])
                        .select();

                    if (error) {
                        console.error('Supabase insert failed:', error);
                        if (showToast) showToast('Chua luu duoc len du lieu chung. Vui long thu lai hoac bao admin kiem tra ket noi.', 'error');
                        else alert('Chua luu duoc len du lieu chung. Vui long thu lai hoac bao admin kiem tra ket noi.');
                        return;
                    } else if (data && data.length > 0) {
                        setInvoices(prev => dedupeExpectedInvoices([...prev, data[0]]));
                    }
                }
            }
            if (activeSubTab === 'team') {
                syncExpectedInvoiceBankInfoToTeamInfo(
                    formData.teamName,
                    formData.account_name,
                    formData.account_number,
                    formData.bank_name
                );
            }
            resetForm();
        } catch (error) {
            console.error('Error in handleSave:', error);
            if (showToast) showToast('Có lỗi xảy ra khi lưu dữ liệu!', 'error');
            else alert('Có lỗi xảy ra khi lưu dữ liệu!');
        }
    };

    const resetForm = () => {
        setIsFormOpen(false);
        setEditingId(null);
        setIsCustomPhase(false);
        setIsCustomTeamName(false);
        setIsCustomPeriod(false);
        setFormData({ projectName: '', preTaxValue: '', vatAmount: '', postTaxValue: '', teamValue: '', accumulatedAdvance: '', periodAdvance: '', teamName: '', phase: '', note: '', payment_period: '', account_name: '', account_number: '', bank_name: '', deductionAmount: '', invoice_month: getCurrentMonthValue(), invoice_no: '', invoice_date: '', display_invoice_date: '' });
    };

    const handleEdit = (inv) => {
        setIsCustomPhase(false);
        setIsCustomTeamName(!inv.teamName ? false : true);
        setIsCustomPeriod(!allPeriods.includes(inv.payment_period) && inv.payment_period !== '');

        setFormData({
            projectName: inv.projectName,
            preTaxValue: inv.preTaxValue || '',
            vatAmount: inv.vatAmount || '',
            postTaxValue: inv.postTaxValue || '',
            teamValue: inv.teamValue ? inv.teamValue.toLocaleString('en-US') : '',
            accumulatedAdvance: inv.accumulatedAdvance ? inv.accumulatedAdvance.toLocaleString('en-US') : '',
            periodAdvance: inv.periodAdvance ? inv.periodAdvance.toLocaleString('en-US') : '',
            teamName: inv.teamName || '',
            phase: inv.phase || (inv.is_derived ? getLatestTeamPhase(invoices, inv.projectName) : ''),
            note: inv.note || '',
            payment_period: inv.payment_period || '',
            account_name: inv.account_name || '',
            account_number: inv.account_number || '',
            bank_name: inv.bank_name || '',
            deductionAmount: inv.deductionAmount ? inv.deductionAmount.toLocaleString('en-US') : '',
            invoice_month: normalizeMonthValue(inv.invoice_month || inv.created_at?.slice(0, 7) || ''),
            invoice_no: inv.invoice_no || '',
            invoice_date: inv.invoice_date || '',
            display_invoice_date: formatInvoiceDateForInput(inv.invoice_date)
        });
        setEditingId(inv.is_derived ? null : inv.id); // dòng tự truy xuất: lưu = tạo mới
        setIsFormOpen(true);
    };

    const executePeriodToggle = async (actionData) => {
        const { type } = actionData;
        const periodInvoices = actionData.periodInvoices.filter(inv => !inv.is_derived);
        try {
            let updatePayload = {};
            if (type === 'APPROVE_QS') updatePayload = { qs_approved: true };
            if (type === 'APPROVE_KT') updatePayload = { accountant_approved: true, is_completed: true };
            if (type === 'REVERT_QS') updatePayload = { qs_approved: false };
            if (type === 'REVERT_KT') updatePayload = { accountant_approved: false, is_completed: false };
            
            const ids = periodInvoices.map(inv => inv.id);
            await supabase
                .from('expected_invoices')
                .update(updatePayload)
                .in('id', ids);
            
            setInvoices(prev => prev.map(inv => {
                if (periodInvoices.find(p => p.id === inv.id)) {
                    return { ...inv, ...updatePayload };
                }
                return inv;
            }));
            setConfirmPeriodAction(null);
        } catch (error) {
            console.error('Error toggling period:', error);
            if (showToast) showToast('Có lỗi xảy ra!', 'error');
            else alert('Có lỗi xảy ra!');
        }
    };

    const handleConfirmTransfer = async () => {
        if (!transferInvoice) return;
        try {
            const { data, error } = await supabase
                .from('expected_invoices')
                .update({
                    cashier_approved: true,
                    cashier_note: 'Đã thanh toán'
                })
                .eq('id', transferInvoice.id)
                .select();

            if (error) throw error;

            if (showToast) showToast('Xác nhận chuyển khoản thành công!', 'success');
            else alert('Xác nhận chuyển khoản thành công!');
            
            setInvoices(prev => prev.map(inv => 
                inv.id === transferInvoice.id 
                    ? { ...inv, cashier_approved: true, cashier_note: transferNote } 
                    : inv
            ));
            setIsConfirmTransferModalOpen(false);
            setTransferInvoice(null);
            setTransferNote('');
        } catch (err) {
            console.error('Failed to confirm transfer:', err);
            if (showToast) showToast('Không thể xác nhận chuyển khoản. Vui lòng thử lại.', 'error');
            else alert('Không thể xác nhận chuyển khoản. Vui lòng thử lại.');
        }
    };

    const handleRenamePeriod = async (oldPeriod, allPeriodInvoices) => {
        const periodInvoices = allPeriodInvoices.filter(inv => !inv.is_derived);
        if (!newPeriodName.trim() || newPeriodName === oldPeriod) {
            setEditingPeriodName(null);
            return;
        }
        
        if (allExistingPeriods.includes(newPeriodName)) {
            setRenameError('Tên kỳ thanh toán này đã tồn tại!');
            return;
        }

        try {
            const ids = periodInvoices.map(inv => inv.id);
            for (const id of ids) {
                await supabase
                    .from('expected_invoices')
                    .update({ payment_period: newPeriodName })
                    .eq('id', id);
            }
            
            setInvoices(prev => prev.map(inv => 
                ids.includes(inv.id) ? { ...inv, payment_period: newPeriodName } : inv
            ));
            
            setEditingPeriodName(null);
        } catch (error) {
            console.error('Error renaming period:', error);
            if (showToast) showToast('Có lỗi xảy ra khi đổi tên!', 'error');
            else alert('Có lỗi xảy ra khi đổi tên!');
        }
    };

    const handleClonePeriod = async (sourcePeriod, targetPeriod) => {
        if (!sourcePeriod || !targetPeriod || targetPeriod.trim() === '') return;
        const target = targetPeriod.trim();
        const isAllAccumulated = sourcePeriod === ALL_ACCUMULATED_TEAMS;
        const targetRows = invoices.filter(inv => inv.payment_period === target);
        const notify = (message) => {
            if (showToast) showToast(message, 'error');
            else alert(message);
        };

        // Lấy theo lũy kế thì được bổ sung vào kỳ đang làm; chép một kỳ cũ thì tên kỳ phải mới.
        if (!isAllAccumulated && targetRows.length > 0) {
            notify('Tên kỳ thanh toán này đã tồn tại!');
            return;
        }
        if (targetRows.some(inv => inv.accountant_approved || inv.is_completed)) {
            notify('Kỳ này đã được Kế toán duyệt, không thể bổ sung thêm tổ đội!');
            return;
        }

        try {
            const accumulatedByTeam = getLatestAccumulatedByTeam(linkedInvoices, target);
            const existingTeams = new Set(targetRows.map(getTeamProjectKey));
            const sourceRows = isAllAccumulated
                ? Array.from(accumulatedByTeam.values()).filter(inv => !existingTeams.has(getTeamProjectKey(inv)))
                : invoices.filter(inv => inv.payment_period === sourcePeriod);

            if (sourceRows.length === 0) {
                notify(isAllAccumulated ? 'Không còn tổ đội nào có lũy kế cần bổ sung vào kỳ này!' : 'Kỳ cũ không có dữ liệu để chép!');
                return;
            }

            const newInvoices = sourceRows.map(inv => {
                const previous = accumulatedByTeam.get(getTeamProjectKey(inv));
                return {
                    projectName: inv.projectName,
                    phase: inv.phase,
                    teamName: inv.teamName,
                    preTaxValue: 0,
                    deductionAmount: 0,
                    accumulatedAdvance: previous ? getAccumulatedToDate(previous) : 0,
                    teamValue: 0,
                    vatAmount: 0,
                    account_name: inv.account_name,
                    account_number: inv.account_number,
                    bank_name: inv.bank_name,
                    note: inv.note,
                    payment_period: target,
                    qs_approved: false,
                    accountant_approved: false,
                    is_completed: false
                };
            });

            const { data, error } = await supabase
                .from('expected_invoices')
                .insert(newInvoices)
                .select();
            
            if (error) {
                console.error('Error inserting cloned invoices:', error);
                if (showToast) showToast('Có lỗi xảy ra khi nhân bản!', 'error');
                else alert('Có lỗi xảy ra khi nhân bản!');
            } else if (data) {
                const formattedNew = data.map(d => ({
                    id: d.id,
                    projectName: d.projectName,
                    phase: d.phase,
                    teamName: d.teamName,
                    preTaxValue: d.preTaxValue,
                    vatAmount: d.vatAmount,
                    postTaxValue: d.postTaxValue,
                    deductionAmount: d.deductionAmount,
                    accumulatedAdvance: d.accumulatedAdvance,
                    teamValue: d.teamValue,
                    periodAdvance: d.teamName ? d.vatAmount : 0,
                    account_name: d.account_name,
                    account_number: d.account_number,
                    bank_name: d.bank_name,
                    note: d.note,
                    created_at: d.created_at,
                    payment_period: d.payment_period,
                    qs_approved: d.qs_approved,
                    accountant_approved: d.accountant_approved,
                    is_completed: d.is_completed
                }));
                setInvoices(prev => [...prev, ...formattedNew]);
                const successMessage = `Đã thêm ${formattedNew.length} tổ đội vào kỳ ${target}!`;
                if (showToast) showToast(successMessage, 'success');
                else alert(successMessage);
                setIsClonePeriodModalOpen(false);
                setCloneSourcePeriod(ALL_ACCUMULATED_TEAMS);
                setCloneTargetPeriod('');
            }
        } catch (error) {
            console.error('Error cloning period:', error);
        }
    };

    const handleDeletePeriod = (periodName, allPeriodInvoices) => {
        const periodInvoices = allPeriodInvoices.filter(inv => !inv.is_derived);
        setDeletePeriodState({ isOpen: true, periodName, periodInvoices, password: '', error: '' });
    };

    const confirmDeletePeriod = async () => {
        if (!deletePeriodState.password) {
            setDeletePeriodState(prev => ({ ...prev, error: 'Vui lòng nhập mật khẩu!' }));
            return;
        }
        if (!deletePeriodState.password || deletePeriodState.password !== adminPassword) {
            setDeletePeriodState(prev => ({ ...prev, error: 'Mật khẩu không chính xác!' }));
            return;
        }

        try {
            const ids = deletePeriodState.periodInvoices.map(inv => inv.id);
            const dbIds = ids.filter(isSupabaseUuid);
            await moveExpectedInvoicesToTrash(deletePeriodState.periodInvoices);

            if (dbIds.length > 0) {
                const { error } = await supabase
                    .from('expected_invoices')
                    .delete()
                    .in('id', dbIds);
                if (error) throw error;
            }
            setInvoices(prev => prev.filter(inv => !ids.includes(inv.id)));
            if (showToast) showToast('Đã xóa toàn bộ dữ liệu trong kỳ!', 'success');
            setDeletePeriodState({ isOpen: false, periodName: '', periodInvoices: [], password: '', error: '' });
        } catch (error) {
            console.error('Error deleting period:', error);
            if (showToast) showToast('Có lỗi xảy ra khi xóa kỳ thanh toán!', 'error');
            setDeletePeriodState(prev => ({ ...prev, error: 'Lỗi server khi xóa!' }));
        }
    };

    const handleBulkAddByMonthV2 = async () => {
        if (!bulkAddMonth) return;

        try {
            const matchedIncomes = incomes.filter(inc => {
                if (!isIncomeInvoiceRow(inc)) return false;
                return getIncomeScanMonth(inc) === bulkAddMonth;
            });

            if (matchedIncomes.length === 0) {
                if (showToast) showToast(`Không tìm thấy đợt thanh toán nào trong tháng ${bulkAddMonth}!`, 'error');
                return;
            }

            const payloads = matchedIncomes.map(inc => {
                const meta = getIncomeInvoiceMeta(inc);
                const invoice_date = meta.invoice_date;
                const invoiceMonth = getIncomeScanMonth(inc);
                const candidate = {
                    projectName: inc.project_name,
                    preTaxValue: inc.amount || 0,
                    vatAmount: inc.vat_amount || 0,
                    postTaxValue: inc.post_tax_amount || 0,
                    teamValue: 0,
                    accumulatedAdvance: 0,
                    teamName: '',
                    phase: inc.phase,
                    invoice_month: invoiceMonth,
                    note: '',
                    payment_period: '',
                    account_name: '',
                    account_number: '',
                    bank_name: '',
                    deductionAmount: 0,
                    qs_approved: false,
                    accountant_approved: false,
                    is_completed: false,
                    invoice_no: meta.invoice_no,
                    invoice_date: invoice_date || null
                };
                const duplicate = invoices.find(inv => getExpectedInvoiceKey(inv) === getExpectedInvoiceKey(candidate));
                return { ...candidate, _duplicateId: duplicate?.id || null };
            });

            const inserts = payloads.filter(item => !item._duplicateId);
            const duplicates = payloads.filter(item => item._duplicateId);

            if (inserts.length > 0) {
                const { data, error } = await supabase
                    .from('expected_invoices')
                    .insert(inserts.map(({ _duplicateId, ...record }) => record))
                    .select();

                if (error) {
                    console.error('Error bulk inserting:', error);
                    if (showToast) showToast('Có lỗi xảy ra khi thêm hàng loạt!', 'error');
                    return;
                }

                if (data) {
                    setInvoices(prev => dedupeExpectedInvoices([...prev, ...data]));
                }
            }

            const updates = [];
            for (const duplicate of duplicates) {
                const { _duplicateId, ...record } = duplicate;
                if (!_duplicateId) continue;

                if (isSupabaseUuid(_duplicateId)) {
                    const { data, error } = await supabase
                        .from('expected_invoices')
                        .update(record)
                        .eq('id', _duplicateId)
                        .select()
                        .single();

                    if (error) {
                        console.error('Error updating duplicate expected invoice:', error);
                        continue;
                    }
                    updates.push(data || { id: _duplicateId, ...record });
                } else {
                    updates.push({ id: _duplicateId, ...record });
                }
            }

            if (updates.length > 0) {
                setInvoices(prev => dedupeExpectedInvoices(prev.map(inv => {
                    const updated = updates.find(row => row.id === inv.id);
                    return updated ? { ...inv, ...updated } : inv;
                })));
            }

            if (inserts.length === 0 && updates.length === 0) {
                if (showToast) showToast(`Các đợt trong tháng ${formatMonthLabel(bulkAddMonth)} đã tồn tại!`, 'error');
                return;
            }

            if (showToast) {
                const updateText = updates.length > 0 ? ` Cập nhật ${updates.length} đợt đã có.` : '';
                showToast(`Đã thêm ${inserts.length} hóa đơn tháng ${formatMonthLabel(bulkAddMonth)}.${updateText}`, 'success');
            }
            setIsBulkAddModalOpen(false);
            setBulkAddMonth('');
        } catch (err) {
            console.error('Error in bulk add:', err);
        }
    };

    const handleDeleteClick = (inv) => {
        const isAuthorizer = currentUser?.role?.toUpperCase() === 'ADMIN';
        if (isAuthorizer) {
            setConfirmDeleteId(inv.id);
        } else {
            setRequestDeleteInvoice(inv);
        }
    };

    const submitDeleteRequest = async (reason) => {
        if (!requestDeleteInvoice) return;
        try {
            const inv = requestDeleteInvoice;
            const recordName = `Dự kiến: ${inv.projectName || ''} - ${inv.teamName || 'HĐ'} - ${inv.phase || ''}`;
            const { error } = await supabase.from('delete_requests').insert([{
                original_table: 'expected_invoices',
                record_id: inv.id,
                record_name: recordName,
                requested_by: currentUser?.username || 'unknown',
                reason: reason.trim(),
                status: 'pending'
            }]);
            if (error) throw error;
            if (showToast) showToast('Đã gửi đề nghị xóa dự kiến tới Admin/QS Trưởng!', 'success');
        } catch (error) {
            if (showToast) showToast('Lỗi khi gửi đề nghị xóa: ' + (error.message || 'không rõ lỗi'), 'error');
        } finally {
            setRequestDeleteInvoice(null);
        }
    };

    const confirmDelete = async () => {
        if (!confirmDeleteId) return;
        try {
            const record = invoices.find(inv => inv.id === confirmDeleteId);
            await moveExpectedInvoicesToTrash(record ? [record] : []);

            if (isSupabaseUuid(confirmDeleteId)) {
                const { error } = await supabase
                    .from('expected_invoices')
                    .delete()
                    .eq('id', confirmDeleteId);
                if (error) throw error;
            }

            setInvoices(prev => prev.filter(inv => inv.id !== confirmDeleteId));
            if (showToast) showToast('Đã xóa hóa đơn dự kiến!', 'success');
        } catch (error) {
            console.error('Error in handleDelete:', error);
            if (showToast) showToast('Xóa thất bại: ' + (error.message || 'không rõ lỗi'), 'error');
        }
        setConfirmDeleteId(null);
    };

    const handleDeleteAll = () => {
        setIsDeleteAllConfirmOpen(true);
    };

    const confirmDeleteAll = async (password) => {
        if (deleteAllTargetInvoices.length === 0) {
            setIsDeleteAllConfirmOpen(false);
            return;
        }

        if (!password || password !== adminPassword) {
            alert('Mật khẩu xác nhận không chính xác!');
            setIsDeleteAllConfirmOpen(false);
            return;
        }
        
        try {
            const idsToDelete = deleteAllTargetInvoices.map(inv => inv.id);
            const dbIdsToDelete = idsToDelete.filter(isSupabaseUuid);
            await moveExpectedInvoicesToTrash(deleteAllTargetInvoices);

            if (dbIdsToDelete.length > 0) {
                const { error } = await supabase
                    .from('expected_invoices')
                    .delete()
                    .in('id', dbIdsToDelete);
                if (error) throw error;
            }
            
            setInvoices(prev => prev.filter(inv => !idsToDelete.includes(inv.id)));
            if (showToast) showToast('Đã xóa tất cả các hóa đơn dự kiến đang hiển thị!', 'success');
        } catch (error) {
            console.error('Error in confirmDeleteAll:', error);
            if (showToast) showToast('Xóa thất bại: ' + (error.message || 'không rõ lỗi'), 'error');
        }
        setIsDeleteAllConfirmOpen(false);
    };

    const handleToggleComplete = async (id, currentStatus) => {
        try {
            const { error } = await supabase
                .from('expected_invoices')
                .update({ is_completed: !currentStatus })
                .eq('id', id);
            
            if (error) {
                console.warn('Supabase update failed, updating locally', error);
            }
            setInvoices(prev => prev.map(inv => 
                inv.id === id ? { ...inv, is_completed: !currentStatus } : inv
            ));
        } catch (error) {
            console.error('Error toggling complete:', error);
            setInvoices(prev => prev.map(inv => 
                inv.id === id ? { ...inv, is_completed: !currentStatus } : inv
            ));
        }
    };

    const updateInvoicePdfUrl = (id, pdfUrl) => {
        setInvoices(prev => prev.map(inv => (
            inv.id === id ? { ...inv, team_pdf_url: pdfUrl } : inv
        )));
    };

    const getInvoicePeriod = (inv) => inv.payment_period || inv.phase || 'Chưa phân kỳ';

    const updateProjectPdfUrl = (projectName, period, pdfUrl) => {
        setInvoices(prev => prev.map(inv => (
            (!projectName || inv.projectName === projectName) && getInvoicePeriod(inv) === period
                ? { ...inv, project_pdf_url: pdfUrl }
                : inv
        )));
    };

    const handleUploadTeamPdf = async (e, inv) => {
        const file = e.target.files?.[0];
        if (!file) return;

        if (file.type !== 'application/pdf' && !file.name.toLowerCase().endsWith('.pdf')) {
            if (showToast) showToast('Vui lòng chọn file PDF!', 'error');
            e.target.value = '';
            return;
        }

        setUploadingPdfId(inv.id);
        try {
            const originalName = file.name.replace(/\.[^/.]+$/, '') || 'team_pdf';
            const sanitizedName = originalName.replace(/[^a-zA-Z0-9.\-_]/g, '_');
            const sanitizedProject = (inv.projectName || 'project').replace(/[^a-zA-Z0-9.\-_]/g, '_');
            const sanitizedTeam = (inv.teamName || 'team').replace(/[^a-zA-Z0-9.\-_]/g, '_');
            const fileStamp = `${file.lastModified}_${file.size}`;
            const filePath = `${sanitizedProject}/team-values/${sanitizedTeam}_${inv.id}_${fileStamp}_${sanitizedName}.pdf`;

            const { error: uploadError } = await supabase.storage
                .from('invoices')
                .upload(filePath, file, {
                    cacheControl: '3600',
                    upsert: false
                });

            if (uploadError) {
                throw new Error(
                    uploadError.message === 'Bucket not found'
                        ? 'Không tìm thấy bucket "invoices". Hãy tạo bucket public tên "invoices" trong Supabase Storage.'
                        : uploadError.message
                );
            }

            const relativePath = `invoices/${filePath}`;

            const { error } = await supabase
                .from('expected_invoices')
                .update({ team_pdf_url: relativePath })
                .eq('id', inv.id);

            if (error) throw error;

            updateInvoicePdfUrl(inv.id, relativePath);
            if (showToast) showToast('Tải lên PDF thành công!', 'success');
        } catch (err) {
            console.error('Error uploading team PDF:', err);
            if (showToast) showToast(err.message || 'Lỗi khi tải lên PDF!', 'error');
        } finally {
            setUploadingPdfId(null);
            e.target.value = '';
        }
    };

    const handleDeleteTeamPdf = async (inv) => {
        const pdfUrl = inv.team_pdf_url || inv.pdf_url;
        try {
            if (pdfUrl && pdfUrl.includes('/public/invoices/')) {
                const parts = pdfUrl.split('/public/invoices/');
                if (parts.length > 1) {
                    const filePath = decodeURIComponent(parts[1]);
                    const { error: storageError } = await supabase.storage.from('invoices').remove([filePath]);
                    if (storageError) console.warn('Error deleting team PDF from storage:', storageError);
                }
            }

            const { error } = await supabase
                .from('expected_invoices')
                .update({ team_pdf_url: null })
                .eq('id', inv.id);

            if (error) throw error;

            updateInvoicePdfUrl(inv.id, null);
            if (showToast) showToast('Đã xóa PDF!', 'success');
        } catch (err) {
            console.error('Error deleting team PDF:', err);
            if (showToast) showToast(err.message || 'Lỗi khi xóa PDF!', 'error');
        } finally {
            setConfirmDeletePdf(null);
        }
    };

    const handleUploadProjectPdf = async (e, projectName, period) => {
        const file = e.target.files?.[0];
        if (!file) return;

        if (file.type !== 'application/pdf' && !file.name.toLowerCase().endsWith('.pdf')) {
            if (showToast) showToast('Vui lòng chọn file PDF!', 'error');
            e.target.value = '';
            return;
        }

        const key = `${projectName}__${period}`;
        setUploadingProjectPdfKey(key);
        try {
            const originalName = file.name.replace(/\.[^/.]+$/, '') || 'project_pdf';
            const sanitizedName = originalName.replace(/[^a-zA-Z0-9.\-_]/g, '_');
            const sanitizedProject = (projectName || 'tong_ky').replace(/[^a-zA-Z0-9.\-_]/g, '_');
            const sanitizedPeriod = (period || 'period').replace(/[^a-zA-Z0-9.\-_]/g, '_');
            const fileStamp = `${file.lastModified}_${file.size}`;
            const filePath = `${sanitizedProject}/project-total/${sanitizedPeriod}_${fileStamp}_${sanitizedName}.pdf`;

            const { error: uploadError } = await supabase.storage.from('invoices').upload(filePath, file, {
                cacheControl: '3600',
                upsert: false
            });
            if (uploadError) throw uploadError;

            const relativePath = `invoices/${filePath}`;
            const ids = invoices
                .filter(inv => (!projectName || inv.projectName === projectName) && getInvoicePeriod(inv) === period)
                .map(inv => inv.id);

            const { error } = await supabase
                .from('expected_invoices')
                .update({ project_pdf_url: relativePath })
                .in('id', ids);
            if (error) throw error;

            updateProjectPdfUrl(projectName, period, relativePath);
            if (showToast) showToast('Tải lên PDF tổng công trình thành công!', 'success');
        } catch (err) {
            console.error('Error uploading project PDF:', err);
            if (showToast) showToast(err.message || 'Lỗi khi tải lên PDF tổng công trình!', 'error');
        } finally {
            setUploadingProjectPdfKey(null);
            e.target.value = '';
        }
    };

    const handleDeleteProjectPdf = async (projectName, period, pdfUrl) => {
        try {
            if (pdfUrl && pdfUrl.includes('/public/invoices/')) {
                const parts = pdfUrl.split('/public/invoices/');
                if (parts.length > 1) {
                    const filePath = decodeURIComponent(parts[1]);
                    const { error: storageError } = await supabase.storage.from('invoices').remove([filePath]);
                    if (storageError) console.warn('Error deleting project PDF from storage:', storageError);
                }
            }

            const ids = invoices
                .filter(inv => (!projectName || inv.projectName === projectName) && getInvoicePeriod(inv) === period)
                .map(inv => inv.id);
            const { error } = await supabase
                .from('expected_invoices')
                .update({ project_pdf_url: null })
                .in('id', ids);
            if (error) throw error;

            updateProjectPdfUrl(projectName, period, null);
            if (showToast) showToast('Đã xóa PDF tổng công trình!', 'success');
        } catch (err) {
            console.error('Error deleting project PDF:', err);
            if (showToast) showToast(err.message || 'Lỗi khi xóa PDF tổng công trình!', 'error');
        } finally {
            setConfirmDeleteProjectPdf(null);
        }
    };

    const changeTableZoom = (delta) => {
        setTableZoom(prev => Math.min(1.25, Math.max(0.45, Number((prev + delta).toFixed(2)))));
    };

    const invoiceMatchesCurrentScope = (inv) => {
        if (activeSubTab === 'invoice') {
            if (String(inv.teamName || '').trim() || String(inv.payment_period || '').trim()) return false;
            if (!inv.postTaxValue && !inv.expectedValue && !inv.preTaxValue && !inv.vatAmount) return false;
        } else if (activeSubTab === 'team') {
            if (!inv.teamValue && !inv.teamName) return false;
            if (inv.accountant_approved) return false;
            if ((currentUser?.role?.toUpperCase() === 'ACCOUNTANT' || (currentUser?.role?.toUpperCase()?.startsWith('KẾ TOÁN') && currentUser?.role?.toUpperCase() !== 'KẾ TOÁN THUẾ')) && !inv.qs_approved) return false;
        } else if (activeSubTab === 'history_team') {
            if (!inv.teamValue && !inv.teamName) return false;
            if (!inv.accountant_approved) return false;
        }

        const hasInvoiceNo = hasExpectedInvoiceNo(inv, incomes);

        if (filterProject && inv.projectName !== filterProject) return false;
        if (filterPhase && inv.phase !== filterPhase) return false;
        if (activeSubTab === 'invoice' && filterInvoiceMonth) {
            // Nếu đã có Số HĐ (đã xuất HĐ), kiểm tra lọc theo tháng HĐ.
            // Nếu CHƯA có Số HĐ, LUÔN LUÔN HIỆN bất kể đang chọn lọc theo tháng HĐ nào.
            if (hasInvoiceNo) {
                const info = getInvoiceInfoFromIncomes(incomes, inv.projectName, inv.phase);
                const m = getInvoiceScheduleMonth(inv, info);
                if (m !== filterInvoiceMonth) return false;
            }
        }
        return true;
    };

    const effectiveInvoices = useMemo(() => {
        if (activeSubTab === 'team') return [...linkedInvoices, ...missingDkRows];
        if (activeSubTab !== 'invoice') return linkedInvoices;

        const combined = [...invoices];
        const existingKeys = new Set(invoices.map(inv => `${(inv.projectName || '').trim().toLowerCase()}__${(inv.phase || '').trim().toLowerCase()}`));

        // Tự động truy xuất tất cả đợt thu từ incomes chưa xuất HĐ
        projects.forEach(p => {
            const projName = p.name;
            const projIncs = incomes.filter(i => (i.project_name || '').trim().toLowerCase() === projName.trim().toLowerCase());
            const phases = [...new Set(projIncs.map(i => i.phase).filter(Boolean))];

            phases.forEach(phase => {
                const key = `${projName.trim().toLowerCase()}__${phase.trim().toLowerCase()}`;
                if (existingKeys.has(key)) return; // Đã có trong expected_invoices

                const info = getInvoiceInfoFromIncomes(incomes, projName, phase);
                const hasNo = Boolean(String(info.invoice_no || '').trim());
                
                // Nếu CHƯA xuất HĐ (chưa có Số HĐ) hoặc có thông tin đợt, tự động truy xuất lên bảng HĐ Dự Kiến
                if (!hasNo && (info.postTaxValue > 0 || info.preTaxValue > 0 || info.vatAmount > 0)) {
                    combined.push({
                        id: `auto_${projName}_${phase}`,
                        projectName: projName,
                        phase: phase,
                        preTaxValue: info.preTaxValue,
                        vatAmount: info.vatAmount,
                        postTaxValue: info.postTaxValue,
                        invoice_no: '',
                        invoice_date: '',
                        note: 'Tự động truy xuất từ đợt chi tiết',
                        is_derived: true
                    });
                }
            });
        });

        return combined;
    }, [activeSubTab, invoices, linkedInvoices, missingDkRows, incomes, projects]);

    const deleteAllTargetInvoices = effectiveInvoices.filter(inv => !inv.is_derived && invoiceMatchesCurrentScope(inv));

    let filteredInvoices = effectiveInvoices.filter(inv => {
        if (!invoiceMatchesCurrentScope(inv)) return false;

        const term = searchTerm.trim().toLowerCase();
        if (!term) return true;

        return (
            (inv.projectName || '').toLowerCase().includes(term) ||
            (inv.phase || '').toLowerCase().includes(term) ||
            (inv.teamName || '').toLowerCase().includes(term) ||
            (inv.account_name || '').toLowerCase().includes(term) ||
            (inv.account_number || '').toLowerCase().includes(term) ||
            (inv.bank_name || '').toLowerCase().includes(term) ||
            (inv.created_by || '').toLowerCase().includes(term) ||
            (inv.note || '').toLowerCase().includes(term) ||
            (formatMonthLabel(inv.invoice_month || inv.created_at?.slice(0, 7) || '')).toLowerCase().includes(term) ||
            (projectDetails?.[inv.projectName]?.contractNo || '').toLowerCase().includes(term)
        );
    });

    if (activeSubTab === 'history_team') {
        filteredInvoices.sort((a, b) => (a.projectName || '').localeCompare(b.projectName || ''));
    } else if (activeSubTab === 'invoice') {
        filteredInvoices.sort((a, b) => {
            const infoA = getInvoiceInfoFromIncomes(incomes, a.projectName, a.phase);
            const infoB = getInvoiceInfoFromIncomes(incomes, b.projectName, b.phase);

            const invoiceDateA = a.invoice_date || infoA.invoice_date || '';
            const invoiceDateB = b.invoice_date || infoB.invoice_date || '';
            const hasDateA = Boolean(String(invoiceDateA).trim());
            const hasDateB = Boolean(String(invoiceDateB).trim());

            // 2. CHỖ HD DỰ KIẾN SẼ LUÔN HIỆN NHỮNG HÓA ĐƠN CHƯA CÓ NGÀY HÓA ĐƠN (ưu tiên đưa lên đầu)
            if (!hasDateA && hasDateB) return -1;
            if (hasDateA && !hasDateB) return 1;

            const hasA = hasExpectedInvoiceNo(a);
            const hasB = hasExpectedInvoiceNo(b);

            if (hasA && !hasB) return -1;
            if (!hasA && hasB) return 1;

            const invoiceNoA = getInvoiceNoSortValue(a.invoice_no);
            const invoiceNoB = getInvoiceNoSortValue(b.invoice_no);
            if (invoiceNoA !== invoiceNoB) return invoiceNoA - invoiceNoB;

            const dateA = getComparableDateValue(invoiceDateA);
            const dateB = getComparableDateValue(invoiceDateB);
            if (dateA && dateB && dateA !== dateB) {
                return dateA.localeCompare(dateB);
            }
            return (a.projectName || '').localeCompare(b.projectName || '');
        });
    }

    const isPrintableTeamRow = useCallback((inv) => {
        if (hideZeroRowsOnPrint && !(parseFloat(inv.teamValue) || 0)) return false;
        return true;
    }, [hideZeroRowsOnPrint]);
    const getPrintableTeamRows = useCallback((rows = []) => rows.filter(isPrintableTeamRow), [isPrintableTeamRow]);

    const printPeriods = [...new Set(filteredInvoices.map(inv => getInvoicePeriod(inv)).filter(Boolean))];
    const printPeriodTitle = printPeriods.length === 1 ? printPeriods[0] : 'TẤT CẢ CÁC KỲ';
    const hasLongPrintNotes = filteredInvoices.some(inv => (inv.note || '').trim().length > 12);
    const teamPrintLayout = useMemo(() => {
        if (activeSubTab !== 'team' && activeSubTab !== 'history_team') {
            return {
                rowCount: 10,
                fontSize: 10.5,
                headerFontSize: 11.5,
                summaryFontSize: 11.5,
                cellPaddingY: 6,
                cellPaddingX: 8,
            };
        }

        const grouped = filteredInvoices.reduce((acc, inv) => {
            const period = inv.payment_period || inv.phase || 'Chưa phân kỳ';
            if (!acc[period]) acc[period] = {};
            const proj = inv.projectName || 'Khác';
            if (!acc[period][proj]) acc[period][proj] = [];
            acc[period][proj].push(inv);
            return acc;
        }, {});

        const rowCount = Object.entries(grouped).reduce((sum, [period, projectGroups]) => {
            if (collapsedPhases[period]) return sum;

            const periodRows = Object.values(projectGroups).flat();
            const visiblePeriodRows = getPrintableTeamRows(periodRows);

            let periodCount = visiblePeriodRows.length > 0 ? 1 : 0; // Period header
            Object.values(projectGroups).forEach(rows => {
                const visibleRows = getPrintableTeamRows(rows);
                if (visibleRows.length > 0) {
                    periodCount += 1 + visibleRows.length; // Project summary + rows
                }
            });

            return sum + periodCount + 1; // Period total
        }, 1); // Table header
        if (rowCount >= 58) {
            return { rowCount, fontSize: 9.5, headerFontSize: 10.5, summaryFontSize: 10.5, cellPaddingY: 4, cellPaddingX: 6 };
        }
        if (rowCount >= 48) {
            return { rowCount, fontSize: 10.0, headerFontSize: 11.0, summaryFontSize: 11.0, cellPaddingY: 5, cellPaddingX: 6 };
        }
        if (rowCount >= 40) {
            return { rowCount, fontSize: 10.5, headerFontSize: 11.5, summaryFontSize: 11.5, cellPaddingY: 6, cellPaddingX: 8 };
        }
        return { rowCount, fontSize: 11.0, headerFontSize: 12.0, summaryFontSize: 12.0, cellPaddingY: 7, cellPaddingX: 8 };
    }, [activeSubTab, filteredInvoices, collapsedPhases, getPrintableTeamRows]);

    const customerDebts = useMemo(() => {
        if (activeSubTab !== 'customer_debt') return [];
        const debts = [];
        
        projects.forEach(p => {
            const name = p.name;
            const details = projectDetails[name] || {};
            const advanceValue = details.advanceValue || 0;
            const settlementValue = Number(details.settlementValue || p.settlement_value || p.settlementValue) || 0;
            const gtblValue = Number(details.gtblValue || p.gtbl_value || p.gtblValue) || 0;
            const projIncomes = incomes.filter(i => i.project_name === name);
            const allPhases = [...new Set(projIncomes.map(i => i.phase).filter(Boolean))].sort(comparePhases);

            allPhases.forEach(phase => {
                const phaseIncs = projIncomes.filter(i => i.phase === phase);
                const invoiceRecords = phaseIncs.filter(i => isIncomeInvoiceRow(i));
                
                let phaseHstt = undefined;
                let isOffsetInvoice = false;
                let invoice_no = '';
                let invoice_date = '';
                let voucher_nos = [];
                
                const sortedInvoices = [...invoiceRecords].sort((a, b) => new Date(b.date || 0) - new Date(a.date || 0));
                
                for (const inv of sortedInvoices) {
                    if (inv.invoice_date) invoice_date = inv.invoice_date;
                    if (inv.note) {
                        try {
                            const parsed = JSON.parse(inv.note);
                            if (parsed && typeof parsed === 'object') {
                                if (!invoice_no && parsed.invoice_no) {
                                    invoice_no = parsed.invoice_no;
                                }
                                if (parsed.invoice_date) {
                                    invoice_date = parsed.invoice_date;
                                }
                                if (parsed.is_offset && phaseHstt === undefined) {
                                    phaseHstt = 0;
                                    isOffsetInvoice = true;
                                    if (parsed.invoice_no) invoice_no = parsed.invoice_no;
                                    if (parsed.invoice_date) invoice_date = parsed.invoice_date;
                                } else if ('actual_received_amount' in parsed && phaseHstt === undefined) {
                                    // HSTT = 0 is intentional; do not fall back to the invoice value.
                                    phaseHstt = Number(parsed.actual_received_amount) || 0;
                                    if (parsed.invoice_no) invoice_no = parsed.invoice_no;
                                    if (parsed.invoice_date) invoice_date = parsed.invoice_date;
                                }
                            }
                        } catch(e) {}
                    }
                    if (phaseHstt === undefined) {
                        const invVal = Number(inv.post_tax_amount || inv.amount) || 0;
                        if (invVal > 0) {
                            phaseHstt = invVal;
                        }
                    }
                }

                let pExpected = 0;
                const phaseLower = (phase || '').toLowerCase();
                const isAdvPhase = phaseLower.includes('tạm ứng') || phaseLower.includes('tam ung');
                
                // A phase without HSTT must not become receivable based on its post-tax amount.
                pExpected = phaseHstt !== undefined ? phaseHstt : 0;

                // An invoice declaration can have zero monetary columns (e.g. advance/GTBL).
                // Count only actual-receipt entries, never the declaration itself.
                const pActual = phaseIncs.filter(i => {
                    if (i.note) {
                        try {
                            const parsed = JSON.parse(i.note);
                            if (parsed?.type_data) return parsed.type_data === 'INCOME_REAL';
                        } catch (e) {}
                    }
                    return i.post_tax_amount === 0 && i.amount === 0 && !isIncomeInvoiceRow(i);
                }).reduce((sum, i) => {
                    let actual = 0;
                    if (i.voucher_no) voucher_nos.push(i.voucher_no);
                    if (i.note) {
                        try {
                            const parsed = JSON.parse(i.note);
                            if (parsed && typeof parsed === 'object') {
                                const act = Number(parsed.actual_received_amount) || 0;
                                const ded = Number(parsed.deduction_amount) || 0;
                                actual = act + ded;
                            }
                        } catch(e) {}
                    }
                    return sum + actual;
                }, 0);
                
                const uniqueVouchers = [...new Set(voucher_nos.filter(Boolean))].join(', ');

                let due_date_str = '';
                let overdue_days = '';
                let manual_due_date = '';
                let default_due_date_raw = '';

                // The customer collection date defaults to 15 business days after the
                // invoice date; Q/S may override it through the saved due_date field.
                if (invoice_date) {
                    const dueDateObj = addBusinessDays(invoice_date, 15);
                    if (dueDateObj) {
                        const yyyy = dueDateObj.getFullYear();
                        const mm = String(dueDateObj.getMonth() + 1).padStart(2, '0');
                        const dd = String(dueDateObj.getDate()).padStart(2, '0');
                        default_due_date_raw = `${yyyy}-${mm}-${dd}`;
                    }
                }

                for (const inv of phaseIncs) {
                    if (inv.note) {
                        try {
                            const parsed = JSON.parse(inv.note);
                            if (parsed && parsed.due_date && (parsed.is_advance || parsed.is_gtbl || parsed.is_due_date_manual)) {
                                manual_due_date = parsed.due_date;
                                break;
                            }
                        } catch(e){}
                    }
                }

                const finalDueDateRaw = manual_due_date || default_due_date_raw;
                if (finalDueDateRaw) {
                    const dueDateObj = new Date(finalDueDateRaw);
                    if (!isNaN(dueDateObj.getTime())) {
                        due_date_str = dueDateObj.toLocaleDateString('vi-VN');
                        
                        const now = new Date();
                        now.setHours(0, 0, 0, 0);
                        const due = new Date(dueDateObj);
                        due.setHours(0, 0, 0, 0);
                        const diffTime = now.getTime() - due.getTime();
                        if (diffTime > 0) {
                            overdue_days = Math.floor(diffTime / (1000 * 60 * 60 * 24));
                        } else {
                            overdue_days = 0;
                        }
                    }
                }

                const remaining = pExpected - pActual;
                // "TN HSTT" tracks the invoice's full amount. If no HSTT was entered,
                // its target is the post-tax invoice value, while "Cần thu" remains 0.
                const invoicePostTaxSum = invoiceRecords.reduce((sum, invoice) => sum + (Number(invoice.post_tax_amount) || Number(invoice.amount) || 0), 0);
                const tnHsttTarget = isOffsetInvoice
                    ? 0
                    : phaseHstt > 0
                    ? phaseHstt
                    : invoicePostTaxSum > 0
                        ? invoicePostTaxSum
                        : pExpected;

                // The receivables list only contains phases whose TN HSTT has not been fully received.
                if (pActual < tnHsttTarget) {
                    debts.push({
                        id: `${name}_${phase}`,
                        projectName: name,
                        contractNo: details.contractNo || '',
                        phase: phase,
                        expected: pExpected,
                        actual: pActual,
                        remaining: remaining,
                        invoice_no: invoice_no,
                        invoice_date: invoice_date ? new Date(invoice_date).toLocaleDateString('vi-VN') : '',
                        due_date: due_date_str,
                        due_date_raw: finalDueDateRaw,
                        overdue_days: overdue_days,
                        voucher_no: uniqueVouchers
                    });
                }
            });
        });
        return debts;
    }, [activeSubTab, projects, projectDetails, incomes]);

    const filteredCustomerDebts = useMemo(() => {
        return customerDebts.filter(debt => {
            const term = searchTerm.toLowerCase();
            if (filterProject && debt.projectName !== filterProject) return false;
            if (filterPhase && debt.phase !== filterPhase) return false;

            return (
                (debt.projectName || '').toLowerCase().includes(term) ||
                (debt.phase || '').toLowerCase().includes(term)
            );
        });
    }, [customerDebts, searchTerm, filterProject, filterPhase]);

    const hasCustomerDebtInvoice = useCallback((debt) => Boolean(String(debt.invoice_no || '').trim()), []);
    const isPrintableCustomerDebtRow = useCallback((debt) => (
        !hideUnissuedCustomerDebtRowsOnPrint || hasCustomerDebtInvoice(debt)
    ), [hideUnissuedCustomerDebtRowsOnPrint, hasCustomerDebtInvoice]);
    const getPrintableCustomerDebtRows = useCallback((rows = []) => rows.filter(isPrintableCustomerDebtRow), [isPrintableCustomerDebtRow]);

    const getCollectorGroup = (projectName) => {
        const details = projectDetails[projectName] || {};
        const gc = details.generalContractor || '';
        const inv = details.investor || '';
        if (gc && gc.trim()) return gc.trim();
        if (inv && inv.trim()) return inv.trim();
        return 'CHƯA PHÂN LOẠI';
    };

    const groupedCustomerDebts = useMemo(() => {
        const groups = {};
        filteredCustomerDebts.forEach(debt => {
            const groupName = getCollectorGroup(debt.projectName);
            if (!groups[groupName]) {
                groups[groupName] = [];
            }
            groups[groupName].push(debt);
        });
        
        // Sort groups: 'CHƯA PHÂN LOẠI' last, others alphabetically
        return Object.entries(groups).sort(([a], [b]) => {
            if (a === 'CHƯA PHÂN LOẠI') return 1;
            if (b === 'CHƯA PHÂN LOẠI') return -1;
            return a.localeCompare(b);
        });
    }, [filteredCustomerDebts, projectDetails]);

    const printableFilteredCustomerDebts = getPrintableCustomerDebtRows(filteredCustomerDebts);

    const customerDebtColumns = [
        { key: 'stt', label: 'STT', className: 'w-16 text-center', cellClassName: 'text-center text-slate-500 font-medium' },
        { key: 'name', label: 'Tên', className: 'min-w-[220px] text-center', cellClassName: 'text-center font-bold text-slate-900' },
        { key: 'phase', label: 'Đợt thanh toán', className: 'w-40 text-center', cellClassName: 'text-center font-bold text-slate-700' },
        { key: 'expected', label: 'Cần thu', className: 'w-44 text-center', cellClassName: 'text-center font-black text-slate-800' },
        { key: 'actual', label: 'Đã thu', className: 'w-40 text-center', cellClassName: 'text-center font-black text-emerald-600' },
        { key: 'remaining', label: 'Còn lại', className: 'w-40 text-center', cellClassName: 'text-center font-black text-rose-600' },
        { key: 'dueDate', label: 'Ngày tới hạn', className: 'w-40 text-center', cellClassName: 'text-center font-medium text-slate-700' },
        { key: 'status', label: 'Hạn', className: 'w-32 text-center', cellClassName: 'text-center font-black' },
        { key: 'invoiceNo', label: 'Số HĐ', className: 'w-44 text-center', cellClassName: 'text-center font-bold text-slate-700' },
        { key: 'invoiceDate', label: 'Ngày HĐ', className: 'w-32 text-center', cellClassName: 'text-center font-medium text-slate-700' },
        { key: 'contractNo', label: 'Số hợp đồng', className: 'w-52 text-center', cellClassName: 'text-center font-medium text-slate-700' },
        { key: 'voucherNo', label: 'Số CT', className: 'w-36 text-center', cellClassName: 'text-center font-medium text-slate-700' }
    ];

    const visibleCustomerDebtColumns = customerDebtColumns.filter(col => customerDebtVisibleColumns[col.key] !== false);

    const customerDebtLayout = useMemo(() => {
        const count = visibleCustomerDebtColumns.length || 1;
        if (count <= 6) {
            return { minWidth: 980, fontSize: '12.6px', headerFontSize: '13px', cellPaddingX: '14px', cellPaddingY: '7.2px', rowHeight: '43px' };
        }
        if (count <= 8) {
            return { minWidth: 1180, fontSize: '12.6px', headerFontSize: '12.5px', cellPaddingX: '12px', cellPaddingY: '7.2px', rowHeight: '43px' };
        }
        return { minWidth: 1450, fontSize: '12.6px', headerFontSize: '12px', cellPaddingX: '10px', cellPaddingY: '7.2px', rowHeight: '43px' };
    }, [visibleCustomerDebtColumns.length]);

    const toggleCustomerDebtColumn = (key) => {
        setCustomerDebtVisibleColumns(prev => ({ ...prev, [key]: prev[key] === false }));
    };

    const handleUpdateDueDate = async (projectName, phase, newDueDate) => {
        const projIncs = incomes.filter(i => i.project_name === projectName && i.phase === phase);
        if (projIncs.length === 0) {
            showToast?.('Không tìm thấy bản ghi đợt thu nào để cập nhật ngày tới hạn!', 'error');
            return;
        }

        const targetIncome = projIncs[0];
        let parsedNote = {};
        if (targetIncome.note) {
            try {
                parsedNote = JSON.parse(targetIncome.note);
                if (typeof parsedNote !== 'object' || parsedNote === null) {
                    parsedNote = {};
                }
            } catch (e) {
                parsedNote = { description: targetIncome.note };
            }
        }

        parsedNote.due_date = newDueDate;

        try {
            const { error } = await supabase
                .from('incomes')
                .update({ note: JSON.stringify(parsedNote) })
                .eq('id', targetIncome.id);

            if (error) throw error;
            
            showToast?.('Cập nhật ngày tới hạn thành công!', 'success');
            if (refreshData) refreshData();
        } catch (err) {
            console.error('Lỗi khi cập nhật ngày tới hạn:', err);
            showToast?.('Lỗi khi cập nhật ngày tới hạn: ' + err.message, 'error');
        }
    };

    const renderCustomerDebtCell = (debt, idx, key) => {
        switch (key) {
            case 'stt':
                return idx + 1;
            case 'name':
                return debt.projectName;
            case 'phase':
                return debt.phase || '-';
            case 'expected':
                return `${formatCurrency(debt.expected)} VNĐ`;
            case 'actual':
                return `${formatCurrency(debt.actual)} VNĐ`;
            case 'remaining':
                return `${formatCurrency(debt.remaining)} VNĐ`;
            case 'dueDate': {
                const isEditing = editingDueDateId === debt.id;
                if (isEditing) {
                    return (
                        <div className="flex items-center gap-1 justify-center" onClick={(e) => e.stopPropagation()}>
                            <input
                                type="date"
                                value={editingDueDateVal}
                                onChange={(e) => setEditingDueDateVal(e.target.value)}
                                className="border border-slate-300 rounded px-1.5 py-0.5 text-xs font-bold text-slate-800 focus:border-indigo-500 outline-none w-28 bg-white"
                                autoFocus
                                onBlur={() => {
                                    if (editingDueDateVal !== debt.due_date_raw) {
                                        handleUpdateDueDate(debt.projectName, debt.phase, editingDueDateVal);
                                    }
                                    setEditingDueDateId(null);
                                }}
                                onKeyDown={(e) => {
                                    if (e.key === 'Enter') {
                                        if (editingDueDateVal !== debt.due_date_raw) {
                                            handleUpdateDueDate(debt.projectName, debt.phase, editingDueDateVal);
                                        }
                                        setEditingDueDateId(null);
                                    } else if (e.key === 'Escape') {
                                        setEditingDueDateId(null);
                                    }
                                }}
                            />
                        </div>
                    );
                }
                return (
                    <div 
                        onClick={(e) => {
                            e.stopPropagation();
                            setEditingDueDateId(debt.id);
                            setEditingDueDateVal(debt.due_date_raw || '');
                        }}
                        className="cursor-pointer hover:bg-slate-100 px-2 py-1 rounded transition text-center min-h-[28px] flex items-center justify-center font-bold text-slate-800 border border-transparent hover:border-slate-300"
                        title="Click để nhập ngày tới hạn thủ công"
                    >
                        {debt.due_date || <span className="text-slate-400 italic font-normal text-[11px]">Chưa nhập</span>}
                    </div>
                );
            }
            case 'status':
                return (
                    debt.overdue_days > 0 ? (
                        <span className="inline-flex rounded-full bg-red-100 px-2.5 py-1 text-xs font-black text-red-700">Trễ {debt.overdue_days} ngày</span>
                    ) : debt.due_date ? (
                        <span className="text-xs font-black text-emerald-600">Trong hạn</span>
                    ) : '-'
                );
            case 'invoiceNo':
                if (debt.invoice_no) return debt.invoice_no;
                if (debt.due_date) return '-';
                return <span className="font-black text-amber-700">Chưa xuất hóa đơn</span>;
            case 'invoiceDate':
                return debt.invoice_date || '-';
            case 'contractNo': {
                if (!debt.contractNo) return '-';
                try {
                    if (debt.contractNo.startsWith('{')) {
                        const parsed = JSON.parse(debt.contractNo);
                        const parts = [];
                        if (parsed.main_contract) parts.push(`Chính: ${parsed.main_contract}`);
                        if (parsed.sub_contract_1) parts.push(`Phụ 1: ${parsed.sub_contract_1}`);
                        if (parsed.sub_contract_2) parts.push(`Phụ 2: ${parsed.sub_contract_2}`);
                        if (parsed.sub_contract_annex) parts.push(`PL HĐ phụ: ${parsed.sub_contract_annex}`);
                        return parts.length > 0 ? parts.join(' | ') : '-';
                    }
                } catch(e) {}
                return debt.contractNo;
            }
            case 'voucherNo':
                return debt.voucher_no || '-';
            default:
                return '-';
        }
    };

    const availablePhases = useMemo(() => {
        if (activeSubTab === 'customer_debt') {
            return [...new Set(customerDebts.filter(i => !filterProject || i.projectName === filterProject).map(i => i.phase).filter(Boolean))].sort();
        }
        return [...new Set(invoices.filter(i => !filterProject || i.projectName === filterProject).map(i => i.phase).filter(Boolean))].sort();
    }, [activeSubTab, invoices, customerDebts, filterProject]);

    return (
        <div className="w-full mx-auto animate-in fade-in duration-500 font-sans text-slate-800 print:w-full print:max-w-none print:bg-white print:text-black">
            <style dangerouslySetInnerHTML={{__html: `
                @media print {
                    @page { margin: 8mm 6mm; }
                    body { -webkit-print-color-adjust: exact; print-color-adjust: exact; background: white !important; }
                    .print-table-container { overflow: visible !important; max-height: none !important; }
                }
            `}} />
            <header className="mb-8 flex justify-between items-center print:hidden">
                <div>
                    <div className="flex items-center gap-3 mb-2">
                        <div className="bg-emerald-100 p-2 rounded-xl">
                            <FileSpreadsheet className="text-emerald-600" size={28} />
                        </div>
                        <h2 className="text-3xl font-black tracking-tight uppercase">Hóa Đơn - Tổ Đội Dự Kiến</h2>
                    </div>
                    <p className="text-slate-500 text-sm mt-1">Quản lý và theo dõi các hóa đơn, tổ đội dự kiến của công trình</p>
                </div>
                
                <div className="flex gap-3">
                    <button 
                        onClick={() => window.print()}
                        className="bg-indigo-50 text-indigo-600 hover:bg-indigo-100 px-4 py-2 rounded-xl font-bold transition flex items-center gap-2 print:hidden"
                        title="In PDF"
                    >
                        <Printer size={20} />
                        <span className="hidden sm:inline">In</span>
                    </button>
                    <button 
                        onClick={() => exportTableToExcel('expected-invoices-table', 'Du_Kien')}
                        className="bg-blue-50 text-blue-600 hover:bg-blue-100 px-4 py-2 rounded-xl font-bold transition flex items-center gap-2 print:hidden"
                        title="Xuất Excel"
                    >
                        <Download size={20} />
                        <span className="hidden sm:inline">Xuất Excel</span>
                    </button>
                    {activeSubTab === 'team' && (
                        <button 
                            onClick={() => setIsClonePeriodModalOpen(true)}
                            className="bg-purple-50 text-purple-600 hover:bg-purple-100 px-4 py-2 rounded-xl font-bold transition flex items-center gap-2 print:hidden"
                        >
                            <Copy size={20} />
                            <span className="hidden sm:inline">Thêm kỳ mới</span>
                        </button>
                    )}
                    {activeSubTab !== 'customer_debt' && (currentUser?.role?.toUpperCase() === 'ADMIN' || currentUser?.role?.toUpperCase() === 'QS TRƯỞNG') && (
                        <button 
                            onClick={handleDeleteAll}
                            disabled={deleteAllTargetInvoices.length === 0}
                            className={`px-6 py-2.5 rounded-xl font-bold transition flex items-center gap-2 ${deleteAllTargetInvoices.length === 0 ? 'bg-slate-100 text-slate-400 cursor-not-allowed' : 'bg-red-50 hover:bg-red-100 text-red-600'}`}
                        >
                            <Trash2 size={20} />
                            Xóa tất cả
                        </button>
                    )}
                    {activeSubTab === 'invoice' && (
                        <button 
                            onClick={() => setIsBulkAddModalOpen(true)}
                            className="bg-indigo-50 hover:bg-indigo-100 text-indigo-600 px-4 py-2 rounded-xl font-bold transition flex items-center gap-2 shadow-lg shadow-indigo-600/10"
                        >
                            <Plus size={20} />
                            <span className="hidden sm:inline">Thêm theo ngày HĐ</span>
                        </button>
                    )}
                    {activeSubTab !== 'customer_debt' && activeSubTab !== 'team_info' && (
                        <button 
                            onClick={() => {
                                resetForm();
                                if (activeSubTab === 'team') {
                                    // Kỳ thanh toán mặc định = kỳ hiện hành
                                    const currentPeriod = getCurrentOpenPeriod(invoices);
                                    if (currentPeriod) setFormData(prev => ({ ...prev, payment_period: currentPeriod }));
                                }
                                setIsFormOpen(true);
                            }}
                            className="bg-emerald-600 hover:bg-emerald-700 text-white px-6 py-2.5 rounded-xl font-bold transition flex items-center gap-2 shadow-lg shadow-emerald-600/20"
                        >
                            <Plus size={20} />
                            Thêm mới
                        </button>
                    )}
                    {activeSubTab === 'team_info' && (
                        <div className="flex gap-2">
                            <button 
                                onClick={handleManualSyncTeamInfo}
                                className="bg-sky-50 text-sky-600 hover:bg-sky-100 px-4 py-2.5 rounded-xl font-bold transition flex items-center gap-2 border border-sky-100"
                                title="Đồng bộ thông tin tài khoản ngân hàng từ Giá Trị Tổ Đội sang"
                            >
                                <RotateCcw size={20} />
                                Cập nhật từ Giá Trị Tổ Đội
                            </button>
                            <button 
                                onClick={() => {
                                    setEditingId(null);
                                    setTeamInfoForm({ team_name: '', account_name: '', account_number: '', bank_name: '' });
                                    setIsCustomTeamInfoName(false);
                                    setIsTeamInfoFormOpen(true);
                                }}
                                className="bg-emerald-600 hover:bg-emerald-700 text-white px-6 py-2.5 rounded-xl font-bold transition flex items-center gap-2 shadow-lg shadow-emerald-600/20"
                            >
                                <Plus size={20} />
                                Thêm mới tổ đội
                            </button>
                        </div>
                    )}
                </div>
            </header>

            <div className="flex gap-6 border-b border-slate-200 mb-6 overflow-x-auto hide-scrollbar print:hidden">
                <button 
                    onClick={() => setActiveSubTab('customer_debt')}
                    className={`pb-3 font-black text-sm px-2 border-b-[3px] transition-colors whitespace-nowrap ${activeSubTab === 'customer_debt' ? 'border-rose-600 text-rose-700' : 'border-transparent text-slate-500 hover:text-slate-800 hover:border-slate-300'}`}
                >
                    CÔNG NỢ THU
                </button>
                <button 
                    onClick={() => setActiveSubTab('invoice')}
                    className={`pb-3 font-black text-sm px-2 border-b-[3px] transition-colors whitespace-nowrap ${activeSubTab === 'invoice' ? 'border-emerald-600 text-emerald-700' : 'border-transparent text-slate-500 hover:text-slate-800 hover:border-slate-300'}`}
                >
                    HĐ DỰ KIẾN
                </button>
                <button 
                    onClick={() => setActiveSubTab('team')}
                    className={`pb-3 font-black text-sm px-2 border-b-[3px] transition-colors whitespace-nowrap ${activeSubTab === 'team' ? 'border-indigo-600 text-indigo-700' : 'border-transparent text-slate-500 hover:text-slate-800 hover:border-slate-300'}`}
                >
                    GIÁ TRỊ TỔ ĐỘI
                </button>
                <button 
                    onClick={() => setActiveSubTab('history_team')}
                    className={`pb-3 font-black text-sm px-2 border-b-[3px] transition-colors whitespace-nowrap ${activeSubTab === 'history_team' ? 'border-amber-600 text-amber-700' : 'border-transparent text-slate-500 hover:text-slate-800 hover:border-slate-300'}`}
                >
                    LỊCH SỬ CHI TỔ ĐỘI
                </button>
                <button 
                    onClick={() => setActiveSubTab('team_info')}
                    className={`pb-3 font-black text-sm px-2 border-b-[3px] transition-colors whitespace-nowrap ${activeSubTab === 'team_info' ? 'border-sky-600 text-sky-700' : 'border-transparent text-slate-500 hover:text-slate-800 hover:border-slate-300'}`}
                >
                    THÔNG TIN TỔ ĐỘI
                </button>
            </div>

            <div className="bg-white p-4 rounded-3xl shadow-sm border border-slate-200 mb-6 flex flex-col md:flex-row gap-4 print:hidden">
                <div className="flex-1 relative">
                    <Search className="absolute left-4 top-3.5 text-slate-400" size={18} />
                    <input 
                        type="text"
                        id="cbpro-expected-invoice-search"
                        name="cbpro-expected-invoice-search"
                        autoComplete="new-password"
                        autoCorrect="off"
                        autoCapitalize="off"
                        spellCheck={false}
                        placeholder="Tìm kiếm..."
                        value={searchTerm}
                        onChange={(e) => setSearchTerm(e.target.value)}
                        className="w-full bg-slate-50 border-2 border-slate-100 rounded-2xl pl-12 pr-4 py-3 text-sm font-bold outline-none focus:border-emerald-500 focus:bg-white transition"
                    />
                </div>
                {activeSubTab !== 'team_info' && (
                    <>
                        <div className="w-full md:w-64">
                            <select
                                value={filterProject}
                                onChange={(e) => {
                                    setFilterProject(e.target.value);
                                    setFilterPhase('');
                                }}
                                className="w-full bg-slate-50 border-2 border-slate-100 rounded-2xl px-4 py-3 text-sm font-bold text-slate-700 outline-none focus:border-emerald-500 focus:bg-white transition"
                            >
                                <option value="">Tất cả công trình</option>
                                {projects.map(p => (
                                    <option key={p.id} value={p.name}>{p.name}</option>
                                ))}
                            </select>
                        </div>
                        <div className="w-full md:w-48">
                            <select
                                value={filterPhase}
                                onChange={(e) => setFilterPhase(e.target.value)}
                                className="w-full bg-slate-50 border-2 border-slate-100 rounded-2xl px-4 py-3 text-sm font-bold text-slate-700 outline-none focus:border-emerald-500 focus:bg-white transition"
                            >
                                <option value="">Tất cả các đợt</option>
                                {availablePhases.map(ph => (
                                    <option key={ph} value={ph}>{ph}</option>
                                ))}
                            </select>
                        </div>
                    </>
                )}

                {activeSubTab === 'invoice' && (
                    <div className="w-full md:w-52">
                        <select
                            value={filterInvoiceMonth}
                            onChange={(e) => setFilterInvoiceMonth(e.target.value)}
                            className="w-full bg-slate-50 border-2 border-slate-100 rounded-2xl px-4 py-3 text-sm font-bold text-slate-700 outline-none focus:border-emerald-500 focus:bg-white transition"
                        >
                            <option value="">Tất cả tháng HĐ</option>
                            {availableInvoiceMonths.map(month => (
                                <option key={month} value={month}>{formatMonthLabel(month)}</option>
                            ))}
                        </select>
                    </div>
                )}
                {activeSubTab === 'customer_debt' && (
                    <button
                        type="button"
                        onClick={() => setHideUnissuedCustomerDebtRowsOnPrint(prev => !prev)}
                        className={`flex items-center justify-center gap-2 px-3 py-2.5 rounded-xl border text-xs font-black transition md:w-auto ${hideUnissuedCustomerDebtRowsOnPrint ? 'bg-indigo-50 text-indigo-700 border-indigo-200 hover:bg-indigo-100' : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100'}`}
                        title={hideUnissuedCustomerDebtRowsOnPrint ? 'Khi in sẽ ẩn dòng công nợ chưa có số HĐ' : 'Khi in sẽ hiện cả dòng công nợ chưa có số HĐ'}
                    >
                        <EyeOff size={18} />
                        <span className="hidden xl:inline">{hideUnissuedCustomerDebtRowsOnPrint ? 'Ẩn chưa xuất HĐ' : 'In cả chưa xuất HĐ'}</span>
                    </button>
                )}
                {(activeSubTab === 'team' || activeSubTab === 'history_team') && (
                    <div className="contents">
                    <button
                        type="button"
                        onClick={() => {
                            setHideZeroVolumeTeamsView(prev => {
                                const next = !prev;
                                try { localStorage.setItem('cbpro_hide_zero_volume_teams', String(next)); } catch(e) {}
                                return next;
                            });
                        }}
                        className={`flex items-center justify-center gap-2 px-3 py-2.5 rounded-xl border text-xs font-black transition md:w-auto ${hideZeroVolumeTeamsView ? 'bg-rose-50 text-rose-700 border-rose-200 hover:bg-rose-100' : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100'}`}
                        title={hideZeroVolumeTeamsView ? 'Đang ẩn tổ đội không có khối lượng kỳ này' : 'Hiển thị tất cả tổ đội'}
                    >
                        {hideZeroVolumeTeamsView ? <EyeOff size={18} /> : <Eye size={18} />}
                        <span className="hidden xl:inline">{hideZeroVolumeTeamsView ? 'Đang ẩn đội 0 KL' : 'Ẩn đội 0 KL'}</span>
                    </button>
                    <button
                        type="button"
                        onClick={() => setHideZeroRowsOnPrint(prev => !prev)}
                        className={`flex items-center justify-center gap-2 px-3 py-2.5 rounded-xl border text-xs font-black transition md:w-auto ${hideZeroRowsOnPrint ? 'bg-amber-50 text-amber-700 border-amber-200 hover:bg-amber-100' : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100'}`}
                        title={hideZeroRowsOnPrint ? 'Khi in sẽ ẩn tổ đội có giá trị kỳ này bằng 0' : 'Khi in sẽ hiện cả tổ đội có giá trị kỳ này bằng 0'}
                    >
                        <Printer size={18} />
                        <span className="hidden xl:inline">{hideZeroRowsOnPrint ? 'Ẩn dòng 0 khi in' : 'In cả dòng 0'}</span>
                    </button>
                    <button
                        type="button"
                        onClick={() => setShowHiddenProjectsView(prev => !prev)}
                        className={`flex items-center justify-center gap-2 px-3 py-2.5 rounded-xl border text-xs font-black transition md:w-auto ${showHiddenProjectsView ? 'bg-indigo-50 text-indigo-700 border-indigo-200 hover:bg-indigo-100' : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100'}`}
                        title={showHiddenProjectsView ? 'Đang hiển thị cả các công trình đã ẩn' : 'Hiển thị các công trình đã ẩn'}
                    >
                        {showHiddenProjectsView ? <Eye size={18} /> : <EyeOff size={18} />}
                        <span className="hidden xl:inline">{showHiddenProjectsView ? 'Đang hiện CT ẩn' : 'Hiện CT đã ẩn'}</span>
                    </button>
                    </div>
                )}
                <div className="flex items-center justify-end gap-2 md:w-40">
                    <button
                        type="button"
                        onClick={() => changeTableZoom(-0.1)}
                        className="p-2.5 rounded-xl border border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100 transition"
                        title="Thu nhỏ bảng"
                    >
                        <ZoomOut size={18} />
                    </button>
                    <button
                        type="button"
                        onClick={() => setTableZoom(1)}
                        className="min-w-12 px-2 py-2 rounded-xl border border-slate-200 bg-white text-xs font-black text-slate-600 tabular-nums"
                        title="Đưa bảng về 100%"
                    >
                        {Math.round(tableZoom * 100)}%
                    </button>
                    <button
                        type="button"
                        onClick={() => changeTableZoom(0.1)}
                        className="p-2.5 rounded-xl border border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100 transition"
                        title="Phóng to bảng"
                    >
                        <ZoomIn size={18} />
                    </button>
                </div>
            </div>

            {activeSubTab === 'customer_debt' && (
                <div className="mb-4 flex flex-wrap items-center gap-2 rounded-3xl border border-slate-200 bg-white p-3 shadow-sm print:hidden">
                    <span className="mr-1 text-xs font-black uppercase tracking-wide text-slate-500">Ẩn/hiện cột:</span>
                    {customerDebtColumns.map(col => {
                        const isVisible = customerDebtVisibleColumns[col.key] !== false;
                        return (
                            <button
                                key={col.key}
                                type="button"
                                onClick={() => toggleCustomerDebtColumn(col.key)}
                                className={`flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-black transition ${isVisible ? 'border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100' : 'border-slate-200 bg-slate-100 text-slate-500 hover:bg-slate-200'}`}
                                title={`${isVisible ? 'Ẩn' : 'Hiện'} cột ${col.label}`}
                            >
                                {isVisible ? <Eye size={14} /> : <EyeOff size={14} />}
                                {col.label}
                            </button>
                        );
                    })}
                    <div className="h-4 w-px bg-slate-200 mx-2" />
                    <button
                        type="button"
                        onClick={() => {
                            const anyExpanded = groupedCustomerDebts.some(([groupName]) => !collapsedGroups[groupName]);
                            if (anyExpanded) {
                                const newCollapsed = {};
                                groupedCustomerDebts.forEach(([groupName]) => {
                                    newCollapsed[groupName] = true;
                                });
                                setCollapsedGroups(newCollapsed);
                            } else {
                                setCollapsedGroups({});
                            }
                        }}
                        className="rounded-full border border-indigo-200 bg-indigo-50 px-3 py-1.5 text-xs font-black text-indigo-700 hover:bg-indigo-100 transition"
                    >
                        {groupedCustomerDebts.some(([groupName]) => !collapsedGroups[groupName]) ? 'Ẩn tất cả công trình' : 'Hiện tất cả công trình'}
                    </button>
                </div>
            )}

            {isFormOpen && (
                <div className="fixed inset-0 bg-slate-900/50 backdrop-blur-sm z-50 flex items-center justify-center p-4 animate-in fade-in duration-200">
                    <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-5xl overflow-hidden animate-in zoom-in-95 duration-200">
                    <div className="bg-slate-900 px-6 py-4 flex justify-between items-center">
                        <h3 className="text-white font-bold text-lg">{editingId ? 'Cập nhật' : 'Thêm mới'} {activeSubTab === 'invoice' ? 'hóa đơn' : 'tổ đội'} dự kiến</h3>
                        <button onClick={resetForm} className="text-slate-400 hover:text-white transition"><X /></button>
                    </div>
                    <form onSubmit={handleSave} className="p-6 flex flex-col gap-6">
                        <div className={activeSubTab === 'invoice' ? 'grid grid-cols-1 md:grid-cols-3 gap-6' : 'grid grid-cols-1 md:grid-cols-2 gap-6'}>
                            <div>
                                <label className="block text-sm font-black text-slate-900 mb-2 uppercase tracking-tight">Tên công trình *</label>
                                <select 
                                    name="projectName" 
                                    value={formData.projectName}
                                    onChange={handleFormChange}
                                    className="w-full bg-slate-50 border-2 border-slate-200 rounded-xl px-4 py-3 text-sm font-bold text-slate-900 outline-none focus:border-emerald-500 focus:bg-white transition"
                                    required
                                >
                                    <option value="">-- Chọn công trình --</option>
                                    {projects.map(p => (
                                        <option key={p.id} value={p.name}>{p.name}</option>
                                    ))}
                                </select>
                            </div>
                            {activeSubTab === 'invoice' ? (
                                <>
                                <div>
                                    <label className="block text-sm font-black text-slate-900 mb-2 uppercase tracking-tight">Đợt</label>
                                    <select 
                                        name="phase_select" 
                                        value={isCustomPhase ? 'Khác' : formData.phase}
                                        onChange={(e) => {
                                            const val = e.target.value;
                                            if (val === 'Khác') {
                                                setIsCustomPhase(true);
                                                setFormData(prev => ({ ...prev, phase: '' }));
                                            } else {
                                                setIsCustomPhase(false);
                                                setFormData(prev => ({ 
                                                    ...prev, 
                                                    phase: val,
                                                    ...buildInvoiceFormPatch(incomes, formData.projectName, val)
                                                }));
                                            }
                                        }}
                                        className="w-full bg-slate-50 border-2 border-slate-200 rounded-xl px-4 py-3 text-sm font-bold text-slate-900 outline-none focus:border-emerald-500 focus:bg-white transition"
                                    >
                                        <option value="">-- Chọn đợt --</option>
                                        {availableFormPhases.map(ph => (
                                            <option key={ph} value={ph}>{ph}</option>
                                        ))}
                                        <option value="Khác">Khác...</option>
                                    </select>
                                    {isCustomPhase && (
                                        <input 
                                            type="text" 
                                            name="phase" 
                                            value={formData.phase}
                                            onChange={handleFormChange}
                                            className="w-full mt-2 bg-slate-50 border-2 border-slate-200 rounded-xl px-4 py-3 text-sm font-bold text-slate-900 outline-none focus:border-emerald-500 focus:bg-white transition"
                                            placeholder="Nhập đợt khác..."
                                        />
                                    )}
                                </div>
                                <div>
                                    <label className="block text-sm font-black text-slate-900 mb-2 uppercase tracking-tight">Ngày hóa đơn</label>
                                    <div className="relative flex items-center">
                                        <input
                                            type="text"
                                            name="display_invoice_date"
                                            value={formData.display_invoice_date || formatInvoiceDateForInput(formData.invoice_date)}
                                            onChange={(e) => {
                                                const val = normalizeDateTextInput(e.target.value);
                                                setFormData(prev => ({
                                                    ...prev,
                                                    display_invoice_date: val,
                                                    invoice_date: val.length === 10 ? parseDateDisplayToIso(val) : ''
                                                }));
                                            }}
                                            placeholder="dd/mm/yyyy"
                                            className="w-full bg-slate-50 border-2 border-slate-200 rounded-xl px-4 py-3 text-sm font-bold text-slate-900 outline-none focus:border-emerald-500 focus:bg-white transition"
                                        />
                                        <input
                                            type="date"
                                            value={formData.invoice_date || ''}
                                            onChange={(e) => {
                                                const val = e.target.value;
                                                setFormData(prev => ({
                                                    ...prev,
                                                    invoice_date: val,
                                                    display_invoice_date: formatInvoiceDateForInput(val)
                                                }));
                                            }}
                                            className="absolute right-3 top-1/2 -translate-y-1/2 opacity-0 cursor-pointer w-8 h-8 z-10"
                                        />
                                        <svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none">
                                            <rect x="3" y="4" width="18" height="18" rx="2" ry="2"></rect>
                                            <line x1="16" y1="2" x2="16" y2="6"></line>
                                            <line x1="8" y1="2" x2="8" y2="6"></line>
                                            <line x1="3" y1="10" x2="21" y2="10"></line>
                                        </svg>
                                    </div>
                                </div>
                                </>
                            ) : (
                                <div className="grid grid-cols-2 gap-4">
                                    <div>
                                        <label className="block text-sm font-black text-slate-900 mb-2 uppercase tracking-tight">Đợt</label>
                                        <input 
                                            type="text" 
                                            name="phase" 
                                            value={formData.phase || ''}
                                            onChange={handleFormChange}
                                            className="w-full bg-slate-50 border-2 border-slate-200 rounded-xl px-4 py-3 text-sm font-bold text-slate-900 outline-none focus:border-indigo-500 focus:bg-white transition"
                                            placeholder="Có thể để trống"
                                        />
                                    </div>
                                    <div>
                                        <label className="block text-sm font-black text-slate-900 mb-2 uppercase tracking-tight">Kỳ thanh toán *</label>
                                        <select 
                                            value={isCustomPeriod ? 'Khác' : (allPeriods.includes(formData.payment_period) ? formData.payment_period : (formData.payment_period ? 'Khác' : ''))}
                                            onChange={(e) => {
                                                if (e.target.value === 'Khác') {
                                                    setIsCustomPeriod(true);
                                                    setFormData(prev => ({ ...prev, payment_period: '' }));
                                                } else {
                                                    setIsCustomPeriod(false);
                                                    setFormData(prev => ({ ...prev, payment_period: e.target.value }));
                                                }
                                            }}
                                            className="w-full bg-slate-50 border-2 border-slate-200 rounded-xl px-4 py-3 text-sm font-bold text-slate-900 outline-none focus:border-indigo-500 focus:bg-white transition"
                                            required
                                        >
                                            <option value="">-- Chọn kỳ thanh toán --</option>
                                            {allPeriods.map(p => <option key={p} value={p}>{p}</option>)}
                                            <option value="Khác">-- Thêm kỳ mới --</option>
                                        </select>
                                        {(isCustomPeriod || (!allPeriods.includes(formData.payment_period) && formData.payment_period)) && (
                                            <input 
                                                type="text" 
                                                name="payment_period" 
                                                value={formData.payment_period || ''}
                                                onChange={handleFormChange}
                                                className="w-full mt-2 bg-slate-50 border-2 border-slate-200 rounded-xl px-4 py-3 text-sm font-bold text-slate-900 outline-none focus:border-indigo-500 focus:bg-white transition"
                                                placeholder="Nhập kỳ thanh toán mới..."
                                                required
                                            />
                                        )}
                                    </div>
                                </div>
                            )}
                        </div>

                        {activeSubTab === 'invoice' ? (
                            <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
                                <div>
                                    <label className="block text-sm font-black text-slate-900 mb-2 uppercase tracking-tight">Giá trị trước thuế</label>
                                        <input 
                                            type="text" 
                                            name="preTaxValue" 
                                            value={formData.preTaxValue ? formatCurrency(formData.preTaxValue) : ''}
                                            onChange={handleNumberChange}
                                            className="w-full bg-slate-50 border-2 border-slate-200 rounded-xl px-4 py-3 text-sm font-bold text-slate-900 outline-none focus:border-emerald-500 focus:bg-white transition"
                                            placeholder="Ví dụ: 150,000,000"
                                        />
                                    </div>
                                    <div>
                                        <label className="block text-sm font-black text-slate-900 mb-2 uppercase tracking-tight">Thuế VAT</label>
                                        <input 
                                            type="text" 
                                            name="vatAmount" 
                                            value={formData.vatAmount ? formatCurrency(formData.vatAmount) : ''}
                                            onChange={handleNumberChange}
                                            className="w-full bg-slate-50 border-2 border-slate-200 rounded-xl px-4 py-3 text-sm font-bold text-slate-900 outline-none focus:border-emerald-500 focus:bg-white transition"
                                            placeholder="Ví dụ: 15,000,000"
                                        />
                                    </div>
                                    <div>
                                        <label className="block text-sm font-black text-slate-900 mb-2 uppercase tracking-tight">Giá trị sau thuế *</label>
                                        <input 
                                            type="text" 
                                            name="postTaxValue" 
                                            value={formData.postTaxValue ? formatCurrency(formData.postTaxValue) : ''}
                                            onChange={handleNumberChange}
                                            className="w-full bg-slate-50 border-2 border-slate-200 rounded-xl px-4 py-3 text-sm font-bold text-slate-900 outline-none focus:border-emerald-500 focus:bg-white transition"
                                            placeholder="Ví dụ: 165,000,000"
                                            required
                                        />
                                    </div>
                            </div>
                        ) : (
                            <>
                                <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                                    <div>
                                        <label className="block text-sm font-black text-slate-900 mb-2 uppercase tracking-tight">Tên tổ đội *</label>
                                        <select 
                                            value={isCustomTeamName ? 'Khác' : (availableTeamNames.includes(formData.teamName) ? formData.teamName : (formData.teamName ? 'Khác' : ''))}
                                            onChange={(e) => {
                                                const val = e.target.value;
                                                if (val === 'Khác') {
                                                    setIsCustomTeamName(true);
                                                    setFormData(prev => ({ ...prev, teamName: '', accumulatedAdvance: '', account_name: '', account_number: '', bank_name: '', periodAdvance: '' }));
                                                } else {
                                                    setIsCustomTeamName(false);
                                                    const teamInvoices = invoices.filter(i => i.projectName === formData.projectName && i.teamName === val && !i.is_completed);
                                                    const lastInvoice = teamInvoices.length > 0 ? teamInvoices[teamInvoices.length - 1] : null;
                                                    const lastAdvance = lastInvoice ? ((parseFloat(lastInvoice.accumulatedAdvance) || 0) + (parseFloat(lastInvoice.teamValue) || 0)) : 0;
                                                    
                                                    const matchedTeamInfo = teamInfoList.find(t => t.team_name.toLowerCase() === val.toLowerCase());
                                                    
                                                    setFormData(prev => ({ 
                                                        ...prev, 
                                                        teamName: val,
                                                        accumulatedAdvance: lastAdvance > 0 ? lastAdvance.toLocaleString('en-US') : '',
                                                        account_name: lastInvoice?.account_name || prev.account_name || '',
                                                        account_number: lastInvoice?.account_number || prev.account_number || '',
                                                        bank_name: lastInvoice?.bank_name || prev.bank_name || ''
                                                    }));
                                                }
                                            }}
                                            className="w-full bg-slate-50 border-2 border-slate-200 rounded-xl px-4 py-3 text-sm font-bold text-slate-900 outline-none focus:border-indigo-500 focus:bg-white transition"
                                        >
                                            <option value="">-- Chọn tổ đội --</option>
                                            {availableTeamNames.map(name => (
                                                <option key={name} value={name}>{name}</option>
                                            ))}
                                            <option value="Khác">Khác...</option>
                                        </select>
                                        {(isCustomTeamName || (!availableTeamNames.includes(formData.teamName) && formData.teamName)) && (
                                            <input 
                                                type="text" 
                                                name="teamName" 
                                                value={formData.teamName || ''}
                                                onChange={handleFormChange}
                                                className="w-full mt-2 bg-slate-50 border-2 border-slate-200 rounded-xl px-4 py-3 text-sm font-bold text-slate-900 outline-none focus:border-indigo-500 focus:bg-white transition"
                                                placeholder="Nhập tên tổ đội..."
                                            />
                                        )}
                                    </div>
                                    <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                                        <div>
                                            <label className="block text-sm font-black text-slate-900 mb-2 uppercase tracking-tight">Giá trị KL</label>
                                            <input 
                                                type="text" 
                                                name="preTaxValue" 
                                                value={formData.preTaxValue || ''}
                                                onChange={(e) => {
                                                    const value = e.target.value.replace(/\D/g, '');
                                                    const preTax = value ? parseInt(value) : 0;
                                                    const deduc = formData.deductionAmount ? parseInt(formData.deductionAmount.toString().replace(/\D/g, '')) : 0;
                                                    setFormData(prev => ({ 
                                                        ...prev, 
                                                        preTaxValue: preTax ? preTax.toLocaleString('en-US') : '',
                                                        teamValue: (preTax - deduc) > 0 ? (preTax - deduc).toLocaleString('en-US') : '0'
                                                    }));
                                                }}
                                                className="w-full bg-slate-50 border-2 border-slate-200 rounded-xl px-4 py-3 text-sm font-black text-amber-600 outline-none focus:border-indigo-500 focus:bg-white transition"
                                                placeholder="Ví dụ: 50,000,000"
                                            />
                                        </div>
                                        <div>
                                            <label className="block text-sm font-black text-slate-900 mb-2 uppercase tracking-tight">Thu lại đội</label>
                                            <input 
                                                type="text" 
                                                name="deductionAmount" 
                                                value={formData.deductionAmount || ''}
                                                onChange={(e) => {
                                                    const value = e.target.value.replace(/\D/g, '');
                                                    const deduc = value ? parseInt(value) : 0;
                                                    const preTax = formData.preTaxValue ? parseInt(formData.preTaxValue.toString().replace(/\D/g, '')) : 0;
                                                    setFormData(prev => ({ 
                                                        ...prev, 
                                                        deductionAmount: deduc ? deduc.toLocaleString('en-US') : '',
                                                        teamValue: (preTax - deduc) > 0 ? (preTax - deduc).toLocaleString('en-US') : '0'
                                                    }));
                                                }}
                                                className="w-full bg-slate-50 border-2 border-slate-200 rounded-xl px-4 py-3 text-sm font-black text-red-600 outline-none focus:border-indigo-500 focus:bg-white transition"
                                                placeholder="Ví dụ: 5,000,000"
                                            />
                                        </div>
                                    </div>
                                </div>
                                <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
                                    <div>
                                        <label className="block text-sm font-black text-slate-900 mb-2 uppercase tracking-tight">Lũy kế kỳ trước</label>
                                        <input 
                                            type="text" 
                                            name="accumulatedAdvance" 
                                            value={formData.accumulatedAdvance || ''}
                                            onChange={(e) => {
                                                const value = e.target.value.replace(/\D/g, '');
                                                setFormData(prev => ({ ...prev, accumulatedAdvance: value ? parseInt(value).toLocaleString('en-US') : '' }));
                                            }}
                                            className="w-full bg-slate-50 border-2 border-slate-200 rounded-xl px-4 py-3 text-sm font-black text-blue-600 outline-none focus:border-indigo-500 focus:bg-white transition"
                                            placeholder="Ví dụ: 50,000,000"
                                        />
                                    </div>
                                    <div>
                                        <label className="block text-sm font-black text-slate-900 mb-2 uppercase tracking-tight">Tạm ứng trong kì</label>
                                        <input 
                                            type="text" 
                                            name="periodAdvance" 
                                            value={formData.periodAdvance || ''}
                                            onChange={(e) => {
                                                const value = e.target.value.replace(/\D/g, '');
                                                setFormData(prev => ({ ...prev, periodAdvance: value ? parseInt(value).toLocaleString('en-US') : '' }));
                                            }}
                                            className="w-full bg-slate-50 border-2 border-slate-200 rounded-xl px-4 py-3 text-sm font-black text-purple-600 outline-none focus:border-indigo-500 focus:bg-white transition"
                                            placeholder="Ví dụ: 10,000,000"
                                        />
                                    </div>
                                    <div>
                                        <label className="block text-sm font-black text-slate-900 mb-2 uppercase tracking-tight">Giá trị kỳ này *</label>
                                        <input 
                                            type="text" 
                                            name="teamValue" 
                                            value={formData.teamValue || ''}
                                            onChange={(e) => {
                                                const value = e.target.value.replace(/\D/g, '');
                                                setFormData(prev => ({ ...prev, teamValue: value ? parseInt(value).toLocaleString('en-US') : '' }));
                                            }}
                                            className="w-full bg-slate-100 border-2 border-slate-200 rounded-xl px-4 py-3 text-sm font-black text-emerald-600 outline-none cursor-not-allowed"
                                            placeholder="Tự động tính..."
                                            readOnly
                                        />
                                    </div>
                                </div>
                                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4 mt-2">
                                    <div>
                                        <label className="block text-sm font-black text-slate-900 mb-2 uppercase tracking-tight">Tên tài khoản</label>
                                        <input 
                                            type="text" 
                                            name="account_name" 
                                            value={formData.account_name || ''}
                                            onChange={handleFormChange}
                                            className="w-full bg-slate-50 border-2 border-slate-200 rounded-xl px-4 py-3 text-sm font-bold text-slate-900 outline-none focus:border-indigo-500 focus:bg-white transition"
                                            placeholder="Tên người nhận..."
                                        />
                                    </div>
                                    <div>
                                        <label className="block text-sm font-black text-slate-900 mb-2 uppercase tracking-tight">Số tài khoản</label>
                                        <input 
                                            type="text" 
                                            name="account_number" 
                                            value={formData.account_number || ''}
                                            onChange={handleFormChange}
                                            className="w-full bg-slate-50 border-2 border-slate-200 rounded-xl px-4 py-3 text-sm font-bold text-slate-900 outline-none focus:border-indigo-500 focus:bg-white transition"
                                            placeholder="Ví dụ: 123456789"
                                        />
                                    </div>
                                    <div>
                                        <label className="block text-sm font-black text-slate-900 mb-2 uppercase tracking-tight">Ngân hàng</label>
                                        <input 
                                            type="text" 
                                            name="bank_name" 
                                            value={formData.bank_name || ''}
                                            onChange={handleFormChange}
                                            className="w-full bg-slate-50 border-2 border-slate-200 rounded-xl px-4 py-3 text-sm font-bold text-slate-900 outline-none focus:border-indigo-500 focus:bg-white transition"
                                            placeholder="Ví dụ: Vietcombank"
                                        />
                                    </div>
                                    <div>
                                        <label className="block text-sm font-black text-slate-900 mb-2 uppercase tracking-tight">Ghi chú</label>
                                        <input 
                                            type="text" 
                                            name="note" 
                                            value={formData.note || ''}
                                            onChange={handleFormChange}
                                            className="w-full bg-slate-50 border-2 border-slate-200 rounded-xl px-4 py-3 text-sm font-bold text-slate-900 outline-none focus:border-emerald-500 focus:bg-white transition"
                                            placeholder="Nhập ghi chú..."
                                        />
                                    </div>
                                </div>
                            </>
                        )}
                        
{activeSubTab === 'invoice' && (
                            <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
                                <div>
                                    <label className="block text-sm font-black text-slate-900 mb-2 uppercase tracking-tight">Số HĐ</label>
                                    <input 
                                        type="text" 
                                        name="invoice_no" 
                                        value={formData.invoice_no || ''}
                                        onChange={handleFormChange}
                                        className="w-full bg-slate-50 border-2 border-slate-200 rounded-xl px-4 py-3 text-sm font-bold text-slate-900 outline-none focus:border-emerald-500 focus:bg-white transition"
                                        placeholder="Ví dụ: HD00123"
                                    />
                                </div>
                                <div className="md:col-span-2">
                                    <label className="block text-sm font-black text-slate-900 mb-2 uppercase tracking-tight">Ghi chú</label>
                                    <input 
                                        type="text" 
                                        name="note" 
                                        value={formData.note || ''}
                                        onChange={handleFormChange}
                                        className="w-full bg-slate-50 border-2 border-slate-200 rounded-xl px-4 py-3 text-sm font-bold text-slate-900 outline-none focus:border-emerald-500 focus:bg-white transition"
                                        placeholder="Nhập ghi chú..."
                                    />
                                </div>
                            </div>
                        )}
                        <div className="mt-2 flex justify-end gap-3 border-t border-slate-100 pt-6">
                            <button type="button" onClick={resetForm} className="px-6 py-2.5 rounded-xl font-bold text-slate-500 hover:bg-slate-100 transition">Hủy</button>
                            <button type="submit" className="px-6 py-2.5 rounded-xl font-bold text-white bg-emerald-600 hover:bg-emerald-700 shadow-lg shadow-emerald-600/20 flex items-center gap-2 transition">
                                <CheckCircle2 size={18} /> Lưu dữ liệu
                            </button>
                        </div>
                    </form>
                </div>
            </div>
            )}

            {activeSubTab === 'team_info' ? (
                <div className="bg-white rounded-3xl shadow-sm border border-slate-200 overflow-hidden">
                    <div className="overflow-x-auto">
                        <table className="w-full text-left border-collapse">
                            <thead>
                                <tr className="bg-slate-900 text-white border-b border-slate-200">
                                    <th className="p-4 font-black uppercase text-xs tracking-wider w-16 text-center">STT</th>
                                    <th className="p-4 font-black uppercase text-xs tracking-wider">Tên Tổ Đội</th>
                                    <th className="p-4 font-black uppercase text-xs tracking-wider">Công Trình</th>
                                    <th className="p-4 font-black uppercase text-xs tracking-wider">Tên TK</th>
                                    <th className="p-4 font-black uppercase text-xs tracking-wider">Số TK</th>
                                    <th className="p-4 font-black uppercase text-xs tracking-wider">Ngân hàng</th>
                                    <th className="p-4 font-black uppercase text-xs tracking-wider text-center w-32">Thao tác</th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-100">
                                {processedTeamList.length === 0 ? (
                                    <tr>
                                        <td colSpan="7" className="p-8 text-center text-slate-500">Chưa có dữ liệu thông tin tổ đội phù hợp.</td>
                                    </tr>
                                ) : (
                                    processedTeamList.map((t, idx) => (
                                        <tr key={t.id} className="hover:bg-slate-50 transition">
                                            <td className="p-4 text-center font-bold text-slate-500">{idx + 1}</td>
                                            <td className="p-4 text-sm font-black text-slate-800">{t.team_name}</td>
                                            <td className="p-4 text-sm font-bold text-amber-700">{t.projectsStr}</td>
                                            <td className="p-4 text-sm font-semibold text-slate-600">{t.account_name || '-'}</td>
                                            <td className="p-4 text-sm font-mono text-slate-600">{t.account_number || '-'}</td>
                                            <td className="p-4 text-sm font-bold text-slate-600">{t.bank_name || '-'}</td>
                                            <td className="p-4 text-center">
                                                <div className="flex items-center justify-center gap-2">
                                                    <button
                                                        onClick={() => {
                                                            setEditingId(t.id);
                                                            setTeamInfoForm({
                                                                team_name: t.team_name,
                                                                account_name: t.account_name || '',
                                                                account_number: t.account_number || '',
                                                                bank_name: t.bank_name || ''
                                                            });
                                                            setIsCustomTeamInfoName(!allProjectTeamNames.includes(t.team_name));
                                                            setIsTeamInfoFormOpen(true);
                                                        }}
                                                        className="p-1.5 bg-blue-50 hover:bg-blue-100 text-blue-600 border border-blue-200 rounded-lg transition"
                                                        title="Sửa"
                                                    >
                                                        <Edit2 size={14} />
                                                    </button>
                                                    <button
                                                        onClick={() => setConfirmDeleteTeamInfoId(t.id)}
                                                        className="p-1.5 bg-red-50 hover:bg-red-100 text-red-500 border border-red-200 rounded-lg transition"
                                                        title="Xóa"
                                                    >
                                                        <Trash2 size={14} />
                                                    </button>
                                                </div>
                                            </td>
                                        </tr>
                                    ))
                                )}
                            </tbody>
                        </table>
                    </div>
                </div>
            ) : (
                <div className="expected-print-report bg-white rounded-3xl shadow-sm border border-slate-200 overflow-hidden print:rounded-none print:border-none print:shadow-none print:overflow-visible">
                <div className="expected-print-scroll overflow-x-auto overflow-y-auto max-h-[calc(100vh-250px)] print:overflow-visible print:max-h-none">
                    <div className="expected-print-zoom" style={{ zoom: tableZoom }}>
                    {activeSubTab === 'customer_debt' && (
                        <div className="expected-print-title">
                            BẢNG THEO DÕI CÔNG NỢ PHẢI THU KHÁCH HÀNG
                        </div>
                    )}
                    {activeSubTab === 'invoice' && (
                        <div className="expected-print-title">
                            BẢNG THEO DÕI HÓA ĐƠN VÀ TIẾN ĐỘ THU TIỀN
                        </div>
                    )}
                    {(activeSubTab === 'team' || activeSubTab === 'history_team') && (
                        <div className="expected-print-title">
                            BẢNG KHỐI LƯỢNG TỔ ĐỘI KỲ {printPeriodTitle}
                        </div>
                    )}
                    <table 
                        id="expected-invoices-table" 
                        className={`w-full text-left border-collapse table-fixed ${activeSubTab === 'team' || activeSubTab === 'history_team' ? 'min-w-[1580px] sm:min-w-[1500px]' : ''} [&_td]:align-middle [&_th]:align-middle [&_th]:h-14 [&_th]:leading-tight [&_td]:leading-tight max-sm:[&_td]:!p-2 max-sm:[&_th]:!p-2 max-sm:[&_td]:!text-[11px] max-sm:[&_th]:!text-[10px] ${activeSubTab === 'team' || activeSubTab === 'history_team' ? 'expected-team-print-table' : ''} ${activeSubTab === 'customer_debt' ? 'expected-customer-debt-print-table' : ''}`}
                        style={{
                            minWidth: activeSubTab === 'customer_debt' ? `${customerDebtLayout.minWidth}px` : undefined,
                            '--row-count': teamPrintLayout.rowCount,
                            '--print-font-size': `${teamPrintLayout.fontSize}pt`,
                            '--print-header-font-size': `${teamPrintLayout.headerFontSize}pt`,
                            '--print-summary-font-size': `${teamPrintLayout.summaryFontSize}pt`,
                            '--print-cell-padding-y': `${teamPrintLayout.cellPaddingY}px`,
                            '--print-cell-padding-x': `${teamPrintLayout.cellPaddingX}px`,
                            '--print-note-width': hasLongPrintNotes ? '10%' : '7%',
                        }}
                    >
                        {activeSubTab === 'customer_debt' && (
                            <colgroup>
                                {visibleCustomerDebtColumns.map(col => (
                                    <col
                                        key={col.key}
                                        style={{
                                            width: ({
                                                stt: '4%', name: '18%', phase: '9%', expected: '10%', actual: '10%', remaining: '10%',
                                                dueDate: '8%', status: '6%', invoiceNo: '8%', invoiceDate: '7%',
                                                contractNo: '10%', voucherNo: '6%'
                                            })[col.key] || '8%'
                                        }}
                                    />
                                ))}
                            </colgroup>
                        )}
                        {activeSubTab === 'invoice' && (
                            <colgroup>
                                <col style={{ width: '4.5%' }} />
                                <col style={{ width: '17.5%' }} />
                                <col style={{ width: '12.5%' }} />
                                <col style={{ width: '12.5%' }} />
                                <col style={{ width: '10.5%' }} />
                                <col style={{ width: '12.5%' }} />
                                <col style={{ width: '7.5%' }} />
                                <col style={{ width: '8.5%' }} />
                                <col style={{ width: '10.5%' }} />
                                <col style={{ width: '4%' }} />
                            </colgroup>
                        )}
                        {(activeSubTab === 'team' || activeSubTab === 'history_team') && (
                            <colgroup>
                                <col className="w-12" />
                                <col className="w-[280px]" />
                                <col className="w-24" />
                                <col className="w-20" />
                                <col className="w-32" />
                                <col className="w-32" />
                                <col className="w-[140px]" />
                                <col className="w-[170px]" />
                                <col className="w-[110px]" />
                                <col className="w-[110px]" />
                                <col className={hasLongPrintNotes ? 'w-[150px]' : 'w-[110px]'} />
                                <col className="w-[72px] print-hide-col" />
                                
                                <col className="w-20 print-hide-col" />
                                <col className="w-24 print-hide-col" />
                            </colgroup>
                        )}
                        <thead>
                            <tr className="bg-slate-900 text-white border-b border-slate-200 sticky top-0 z-20">
                                {activeSubTab === 'customer_debt' ? (
                                    visibleCustomerDebtColumns.map(col => (
                                        <th
                                            key={col.key}
                                            className={`font-black uppercase ${col.className || ''}`}
                                            style={{
                                                padding: `${customerDebtLayout.cellPaddingY} ${customerDebtLayout.cellPaddingX}`,
                                                fontSize: customerDebtLayout.headerFontSize
                                            }}
                                        >
                                                <div className="flex items-center justify-center gap-2">
                                                <button
                                                    type="button"
                                                    onClick={() => toggleCustomerDebtColumn(col.key)}
                                                    className="print:hidden rounded-lg border border-white/15 bg-white/10 p-1 text-white/80 hover:bg-white/20 hover:text-white"
                                                    title={`Ẩn cột ${col.label}`}
                                                >
                                                    <Eye size={14} />
                                                </button>
                                                <span>{col.label}</span>
                                            </div>
                                        </th>
                                    ))
                                ) : activeSubTab === 'customer_debt' ? null : (
                                    <>
                                        <th className="p-4 font-black uppercase text-sm text-center">STT</th>
                                <th className="p-4 font-black uppercase text-sm">
                                    {activeSubTab === 'customer_debt' ? 'Tên' : (activeSubTab === 'team' || activeSubTab === 'history_team' ? 'Tên tổ đội' : 'Tên công trình')}
                                </th>
                                    </>
                                )}
                                {activeSubTab === 'invoice' ? (
                                    <>
                                        <th className="p-4 font-black uppercase text-sm text-center">Ngày hóa đơn</th>
                                        <th className="p-4 font-black text-slate-100 uppercase text-sm text-center">Giá trị trước thuế</th>
                                        <th className="p-4 font-black text-slate-100 uppercase text-sm text-center">Thuế VAT</th>
                                        <th className="p-4 font-black text-slate-100 uppercase text-sm text-center">Giá trị sau thuế</th>
                                        <th className="p-4 font-black uppercase text-sm text-center">Đợt</th>
                                        <th className="p-4 font-black uppercase text-sm text-center">Số HĐ</th>
                                        <th className="p-4 font-black uppercase text-sm text-center">Ghi chú</th>
                                        <th className="p-4 font-black uppercase text-sm text-center print:hidden">Thao tác</th>
                                    </>
                                ) : activeSubTab === 'team' || activeSubTab === 'history_team' ? (
                                    <>
                                        <th className="p-3 font-black uppercase text-sm text-center">Thực chi</th>
                                        <th className="p-3 font-black uppercase text-sm text-center">Tạm ứng trong kì</th>
                                        <th className="p-3 font-black uppercase text-sm text-center">Thu</th>
                                        <th className="p-3 font-black uppercase text-sm text-center whitespace-normal"><span className="block text-center">Lũy kế</span><span className="block text-center">kì trước</span></th>
                                        <th className="p-3 font-black uppercase text-sm text-center whitespace-normal"><span className="block text-center">Lũy kế</span><span className="block text-center">kỳ này</span></th>
                                        <th className="p-3 font-black uppercase text-sm text-center whitespace-normal"><span className="block text-center">Lũy kế</span><span className="block text-center">đến nay</span></th>
                                        <th className="p-3 font-black uppercase text-sm text-center">Tên TK</th>
                                        <th className="p-3 font-black uppercase text-sm text-center">Số TK</th>
                                        <th className="p-3 font-black uppercase text-sm text-center">Ngân hàng</th>
                                        <th className="p-3 font-black uppercase text-sm text-center">Ghi chú</th>
                                        <th className="p-3 font-black uppercase text-sm text-center print:hidden">Đợt</th>
                                        
                                        <th className="p-4 font-black uppercase text-sm text-center print:hidden">PDF</th>
                                        <th className="p-4 font-black uppercase text-sm text-center print:hidden">Thao tác</th>
                                    </>
                                ) : activeSubTab === 'customer_debt' ? null : (
                                    <>
                                        <th className="p-4 font-black uppercase text-sm">Số hợp đồng</th>
                                        <th className="p-4 font-black uppercase text-sm">Số HĐ</th>
                                        <th className="p-4 font-black uppercase text-sm">Ngày HĐ</th>
                                        <th className="p-4 font-black uppercase text-sm">Ngày tới hạn</th>
                                        <th className="p-4 font-black uppercase text-sm text-center">Quá hạn</th>
                                        <th className="p-4 font-black uppercase text-sm">Số CT</th>
                                        <th className="p-4 font-black uppercase text-sm">Đợt TT</th>
                                        <th className="p-4 font-black text-slate-100 uppercase text-sm text-right w-40">Cần thu (HSTT)</th>
                                        <th className="p-4 font-black text-slate-100 uppercase text-sm text-right w-40">Đã thu</th>
                                        <th className="p-4 font-black text-slate-100 uppercase text-sm text-right w-40">Còn lại</th>
                                    </>
                                )}
                            </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                            {activeSubTab === 'customer_debt' ? (
                                filteredCustomerDebts.length === 0 ? (
                                    <tr>
                                        <td colSpan={visibleCustomerDebtColumns.length || 1} className="p-8 text-center text-slate-500">Chưa có dữ liệu phù hợp.</td>
                                    </tr>
                                ) : (
                                    (() => {
                                        let globalIdx = 0;
                                        return groupedCustomerDebts.map(([groupName, debts]) => {
                                            const printableDebts = getPrintableCustomerDebtRows(debts);
                                            const isCollapsed = collapsedGroups[groupName];
                                            return (
                                            <React.Fragment key={groupName}>
                                                <tr 
                                                    onClick={() => {
                                                        setCollapsedGroups(prev => ({
                                                            ...prev,
                                                            [groupName]: !prev[groupName]
                                                        }));
                                                    }}
                                                    className={`h-12 bg-indigo-50 border-y-2 border-indigo-200/80 sticky top-[52px] z-10 print:bg-slate-200 print:border-slate-400 print:text-black cursor-pointer select-none hover:bg-indigo-100/70 transition-colors ${printableDebts.length === 0 ? 'print:hidden' : ''}`}
                                                >
                                                    {visibleCustomerDebtColumns.map(col => {
                                                        if (col.key === 'stt') {
                                                            return (
                                                                <td key={col.key} className="p-4 text-center text-[12px] print:text-black font-black text-indigo-900">
                                                                    {isCollapsed ? '▶' : '▼'}
                                                                </td>
                                                            );
                                                        }
                                                        if (col.key === 'name') {
                                                            return (
                                                                <td key={col.key} className="p-4 text-left font-black text-[16px] text-indigo-950 uppercase tracking-wider print:text-black print:text-[16px] print:font-black">
                                                                    🏢 {groupName}
                                                                </td>
                                                            );
                                                        }
                                                        if (col.key === 'expected') {
                                                            return (
                                                                <td key={col.key} className="p-4 text-center font-black text-[14px] text-slate-800 bg-indigo-100/30 print:text-black print:text-[14px] print:font-black print:bg-slate-300/30">
                                                                    {formatCurrency(printableDebts.reduce((sum, d) => sum + d.expected, 0))} VNĐ
                                                                </td>
                                                            );
                                                        }
                                                        if (col.key === 'actual') {
                                                            return (
                                                                <td key={col.key} className="p-4 text-center font-black text-[14px] text-emerald-700 bg-indigo-100/30 print:text-black print:text-[14px] print:font-black print:bg-slate-300/30">
                                                                    {formatCurrency(printableDebts.reduce((sum, d) => sum + d.actual, 0))} VNĐ
                                                                </td>
                                                            );
                                                        }
                                                        if (col.key === 'remaining') {
                                                            return (
                                                                <td key={col.key} className="p-4 text-center font-black text-[14px] text-rose-700 bg-indigo-100/30 print:text-black print:text-[14px] print:font-black print:bg-slate-300/30">
                                                                    {formatCurrency(printableDebts.reduce((sum, d) => sum + d.remaining, 0))} VNĐ
                                                                </td>
                                                            );
                                                        }
                                                        return <td key={col.key} className="p-4 text-center text-slate-400 text-[12px] font-bold print:text-slate-600">---</td>;
                                                    })}
                                                </tr>
                                                {!isCollapsed && debts.map((debt) => {
                                                    const currentIdx = globalIdx++;
                                                    const hideUnissuedDebtInPrint = hideUnissuedCustomerDebtRowsOnPrint && !hasCustomerDebtInvoice(debt);
                                                    return (
                                                        <tr
                                                            key={debt.id}
                                                            className={`h-9 hover:bg-slate-50 transition group ${hideUnissuedDebtInPrint ? 'print:hidden' : ''}`}
                                                            style={{ height: customerDebtLayout.rowHeight }}
                                                        >
                                                            {visibleCustomerDebtColumns.map(col => (
                                                                <td
                                                                    key={col.key}
                                                                    className={`${col.cellClassName || ''}`}
                                                                    style={{
                                                                        padding: `${customerDebtLayout.cellPaddingY} ${customerDebtLayout.cellPaddingX}`,
                                                                        fontSize: customerDebtLayout.fontSize,
                                                                        lineHeight: 1.1
                                                                    }}
                                                                >
                                                                    {renderCustomerDebtCell(debt, currentIdx, col.key)}
                                                                </td>
                                                            ))}
                                                        </tr>
                                                    );
                                                })}
                                            </React.Fragment>
                                        );});
                                    })()
                                )
                            ) : (
                                filteredInvoices.length === 0 ? (
                                    <tr>
                                        <td colSpan={activeSubTab === 'invoice' ? 10 : 15} className="p-8 text-center text-slate-500">Chưa có dữ liệu phù hợp.</td>
                                    </tr>
                                ) : activeSubTab === 'team' || activeSubTab === 'history_team' ? (
                                    Object.entries(
                                        filteredInvoices.reduce((acc, inv) => {
                                            const period = inv.payment_period || inv.phase || 'Chưa phân kỳ';
                                            if (!acc[period]) acc[period] = {};
                                            const proj = inv.projectName || 'Khác';
                                            if (!acc[period][proj]) acc[period][proj] = [];
                                            acc[period][proj].push(inv);
                                            return acc;
                                        }, {})
                                    ).map(([period, projectGroups]) => {
                                        const periodInvoices = Object.values(projectGroups).flat();
                                        const printablePeriodInvoices = getPrintableTeamRows(periodInvoices);
                                        const hasPrintablePeriodRows = printablePeriodInvoices.length > 0;
                                        const isQsApproved = periodInvoices[0]?.qs_approved;
                                        const isKtApproved = periodInvoices[0]?.accountant_approved;
                                        const role = currentUser?.role?.toUpperCase();
                                        const canApproveQs = (role === 'QS' || role === 'QS TRƯỞNG' || role === 'ADMIN') && !isQsApproved;
                                        const canRevertQs = (role === 'QS' || role === 'QS TRƯỞNG' || role === 'ADMIN') && isQsApproved && !isKtApproved;
                                        const canApproveKt = (role === 'ACCOUNTANT' || role?.startsWith('KẾ TOÁN') || role === 'ADMIN') && isQsApproved && !isKtApproved;
                                        const canRevertKt = (role === 'ACCOUNTANT' || role?.startsWith('KẾ TOÁN') || role === 'ADMIN') && isKtApproved;

                                        return (
                                        <React.Fragment key={period}>
                                            <tr className={`bg-slate-900 cursor-pointer hover:bg-slate-800 transition sticky top-[52px] z-10 ${!hasPrintablePeriodRows ? 'print:hidden' : ''}`} onClick={() => setCollapsedPhases(prev => ({ ...prev, [period]: !prev[period] }))}>
                                                <td colSpan={15} className="p-4 py-5">
                                                    <div className="flex items-center justify-between">
                                                        <div className="flex items-center gap-2">
                                                            <div className="p-1 bg-slate-800 rounded-md">
                                                                {collapsedPhases[period] ? <ChevronRight size={18} className="text-white" /> : <ChevronDown size={18} className="text-white" />}
                                                            </div>
                                                            {editingPeriodName === period ? (
                                                                <div className="flex flex-col ml-2" onClick={e => e.stopPropagation()}>
                                                                    <div className="flex items-center gap-2">
                                                                        <input 
                                                                            type="text" 
                                                                            value={newPeriodName}
                                                                            onChange={e => { setNewPeriodName(e.target.value); setRenameError(''); }}
                                                                            className="px-2 py-1 text-sm text-slate-900 bg-white font-bold rounded outline-none"
                                                                            autoFocus
                                                                        />
                                                                        <button onClick={() => handleRenamePeriod(period, periodInvoices)} className="bg-emerald-500 hover:bg-emerald-400 text-white p-1 rounded transition">
                                                                            <CheckCircle2 size={16} />
                                                                        </button>
                                                                        <button onClick={() => { setEditingPeriodName(null); setRenameError(''); }} className="bg-slate-500 hover:bg-slate-400 text-white p-1 rounded transition">
                                                                            <X size={16} />
                                                                        </button>
                                                                    </div>
                                                                    {renameError && <span className="text-rose-400 text-xs mt-1 font-bold">{renameError}</span>}
                                                                </div>
                                                            ) : (
                                                                <div className="flex items-center gap-2">
                                                                    <span className="font-black text-white text-sm uppercase tracking-wider">KỲ THANH TOÁN: {period}</span>
                                                                    <button 
                                                                        onClick={(e) => { e.stopPropagation(); setEditingPeriodName(period); setNewPeriodName(period); }} 
                                                                        className="text-slate-400 hover:text-white transition p-1"
                                                                        title="Đổi tên kỳ thanh toán"
                                                                    >
                                                                        <Edit2 size={14} />
                                                                    </button>
                                                                    {currentUser?.role?.toUpperCase() === 'ADMIN' && (
                                                                        <button 
                                                                            onClick={(e) => { e.stopPropagation(); handleDeletePeriod(period, periodInvoices); }} 
                                                                            className="text-slate-400 hover:text-rose-400 transition p-1"
                                                                            title="Xóa toàn bộ kỳ này"
                                                                        >
                                                                            <Trash2 size={14} />
                                                                        </button>
                                                                    )}
                                                                </div>
                                                            )}
                                                            {isKtApproved ? (
                                                                <span className="ml-3 bg-emerald-500/20 text-emerald-400 border border-emerald-500/30 px-2 py-0.5 rounded-md text-xs font-bold flex items-center gap-1"><CheckCircle2 size={12}/> KẾ TOÁN: ĐÃ DUYỆT</span>
                                                            ) : isQsApproved ? (
                                                                <span className="ml-3 bg-blue-500/20 text-blue-400 border border-blue-500/30 px-2 py-0.5 rounded-md text-xs font-bold flex items-center gap-1"><CheckCircle2 size={12}/> QS: ĐÃ DUYỆT</span>
                                                            ) : null}
                                                        </div>
                                                        <div className="flex gap-2">
                                                            {activeSubTab === 'team' && canApproveQs && (
                                                                <button 
                                                                    onClick={(e) => { e.stopPropagation(); setConfirmPeriodAction({period, periodInvoices, type: 'APPROVE_QS'}); }} 
                                                                    className="px-4 py-2 bg-emerald-600 hover:bg-emerald-500 text-white rounded-lg font-black text-xs flex items-center gap-2 transition shadow-sm"
                                                                >
                                                                    <CheckCircle2 size={16} /> DUYỆT QS KỲ NÀY
                                                                </button>
                                                            )}
                                                            {activeSubTab === 'team' && canRevertQs && (
                                                                <button 
                                                                    onClick={(e) => { e.stopPropagation(); setConfirmPeriodAction({period, periodInvoices, type: 'REVERT_QS'}); }} 
                                                                    className="px-4 py-2 bg-amber-600 hover:bg-amber-500 text-white rounded-lg font-black text-xs flex items-center gap-2 transition shadow-sm"
                                                                >
                                                                    <RotateCcw size={16} /> HOÀN TÁC QS
                                                                </button>
                                                            )}
                                                            {activeSubTab === 'team' && canApproveKt && (
                                                                <button 
                                                                    onClick={(e) => { e.stopPropagation(); setConfirmPeriodAction({period, periodInvoices, type: 'APPROVE_KT'}); }} 
                                                                    className="px-4 py-2 bg-emerald-600 hover:bg-emerald-500 text-white rounded-lg font-black text-xs flex items-center gap-2 transition shadow-sm"
                                                                >
                                                                    <CheckCircle2 size={16} /> DUYỆT KẾ TOÁN
                                                                </button>
                                                            )}
                                                            {activeSubTab === 'history_team' && canRevertKt && (
                                                                <button 
                                                                    onClick={(e) => { e.stopPropagation(); setConfirmPeriodAction({period, periodInvoices, type: 'REVERT_KT'}); }} 
                                                                    className="px-4 py-2 bg-amber-600 hover:bg-amber-500 text-white rounded-lg font-black text-xs flex items-center gap-2 transition shadow-sm"
                                                                >
                                                                    <RotateCcw size={16} /> HOÀN TÁC KẾ TOÁN
                                                                </button>
                                                            )}
                                                        </div>
                                                    </div>
                                                </td>
                                            </tr>
                                            {!collapsedPhases[period] && Object.entries(projectGroups).sort((a, b) => a[0].localeCompare(b[0])).map(([projName, groupInvoices], projIdx) => {
                                                const isProjectHidden = hiddenProjects.includes(projName);
                                                if (isProjectHidden && !showHiddenProjectsView) return null;
                                                const projectColors = [
                                                    { bg: 'bg-orange-50', text: 'text-orange-800', border: 'border-orange-200', rowBorder: 'border-l-orange-400' },
                                                    { bg: 'bg-blue-50', text: 'text-blue-800', border: 'border-blue-200', rowBorder: 'border-l-blue-400' },
                                                    { bg: 'bg-emerald-50', text: 'text-emerald-800', border: 'border-emerald-200', rowBorder: 'border-l-emerald-400' },
                                                    { bg: 'bg-purple-50', text: 'text-purple-800', border: 'border-purple-200', rowBorder: 'border-l-purple-400' },
                                                    { bg: 'bg-rose-50', text: 'text-rose-800', border: 'border-rose-200', rowBorder: 'border-l-rose-400' },
                                                    { bg: 'bg-cyan-50', text: 'text-cyan-800', border: 'border-cyan-200', rowBorder: 'border-l-cyan-400' },
                                                ];
                                                const color = projectColors[projIdx % projectColors.length];
                                                const sortedGroupInvoices = [...groupInvoices].sort((a, b) => {
                                                    const aVal = parseFloat(a.teamValue) || 0;
                                                    const bVal = parseFloat(b.teamValue) || 0;
                                                    if (aVal !== 0 || bVal !== 0) {
                                                        if (aVal === 0) return 1;
                                                        if (bVal === 0) return -1;
                                                        return (a.teamName || '').localeCompare(b.teamName || '');
                                                    }
                                                    const prevPeriod = allPeriods[allPeriods.indexOf(period) - 1];
                                                    if (prevPeriod) {
                                                        const getPrevValue = (inv) => {
                                                            const prevInv = invoices.find(i => 
                                                                i.payment_period === prevPeriod && 
                                                                i.projectName === inv.projectName && 
                                                                i.teamName === inv.teamName
                                                            );
                                                            return prevInv ? (parseFloat(prevInv.teamValue) || 0) : 0;
                                                        };
                                                        const aPrev = getPrevValue(a);
                                                        const bPrev = getPrevValue(b);
                                                        if (aPrev !== 0 || bPrev !== 0) {
                                                            if (aPrev === 0) return 1;
                                                            if (bPrev === 0) return -1;
                                                            return (a.teamName || '').localeCompare(b.teamName || '');
                                                        }
                                                    }
                                                    return (a.teamName || '').localeCompare(b.teamName || '');
                                                });
                                                const printableGroupInvoices = getPrintableTeamRows(sortedGroupInvoices);
                                                const hasPrintableGroupRows = printableGroupInvoices.length > 0;
                                                return (
                                                <React.Fragment key={projName}>
                                                    <tr 
                                                        className={`expected-project-summary-row group/project ${color.bg} border-y ${color.border} cursor-pointer hover:opacity-90 select-none ${!hasPrintableGroupRows ? 'print:hidden' : ''} ${groupInvoices.every(inv => !(parseFloat(inv.preTaxValue) || 0)) ? 'grayscale opacity-60' : ''}`}
                                                        onClick={() => setCollapsedProjects(prev => ({ ...prev, [`${period}_${projName}`]: !prev[`${period}_${projName}`] }))}
                                                    >
                                                        <td className="text-center p-3">
                                                            <div className="flex items-center justify-center print:hidden">
                                                                {collapsedProjects[`${period}_${projName}`] ? <ChevronRight size={16} className={color.text} /> : <ChevronDown size={16} className={color.text} />}
                                                            </div>
                                                        </td>
                                                        <td 
                                                            className={`p-3 font-black ${color.text} text-sm uppercase text-left group-hover/project:opacity-100`}
                                                            onDoubleClick={(e) => { e.stopPropagation(); onNavigateToProject && onNavigateToProject(projName); }}
                                                            title="Click đúp để xem chi tiết công trình"
                                                        >
                                                            <div className="flex items-center gap-2">
                                                                <span className="hover:underline">{projName}:</span>
                                                                <button
                                                                    onClick={(e) => {
                                                                        e.stopPropagation();
                                                                        toggleProjectVisibility(projName);
                                                                    }}
                                                                    className={`p-1 rounded-md opacity-0 group-hover/project:opacity-100 transition-opacity ${isProjectHidden ? 'bg-slate-200 text-slate-700' : 'bg-rose-100 text-rose-600 hover:bg-rose-200'} print:hidden`}
                                                                    title={isProjectHidden ? "Bỏ ẩn công trình này" : "Ẩn công trình này"}
                                                                >
                                                                    {isProjectHidden ? <Eye size={14} /> : <EyeOff size={14} />}
                                                                </button>
                                                            </div>
                                                        </td>
                                                        <td className="p-3 text-sm text-center tabular-nums font-black text-emerald-600">{formatCurrency(printableGroupInvoices.reduce((sum, inv) => sum + (parseFloat(inv.teamValue) || 0), 0))}</td>
                                                        <td className="p-3 text-sm text-center tabular-nums font-black text-purple-600">{formatCurrency(printableGroupInvoices.reduce((sum, inv) => sum + (parseFloat(inv.periodAdvance) || 0), 0))}</td>
                                                        <td className="p-3 text-sm text-center tabular-nums font-black text-red-600">{formatCurrency(printableGroupInvoices.reduce((sum, inv) => sum + (parseFloat(inv.deductionAmount) || 0), 0))}</td>
                                                        <td className="p-3 text-sm text-center tabular-nums font-black text-blue-600">{formatCurrency(groupInvoices.reduce((sum, inv) => sum + (parseFloat(inv.accumulatedAdvance) || 0), 0))}</td>
                                                        <td className="p-3 text-sm text-center tabular-nums font-black text-amber-600">{formatCurrency(printableGroupInvoices.reduce((sum, inv) => sum + (parseFloat(inv.preTaxValue) || 0), 0))}</td>
                                                        <td className="p-3 text-sm text-center tabular-nums font-black text-indigo-600">{formatCurrency(groupInvoices.reduce((sum, inv) => sum + getAccumulatedToDate(inv), 0))}</td>
                                                        <td colSpan={7}></td>
                                                    </tr>
                                                    {!collapsedProjects[`${period}_${projName}`] && sortedGroupInvoices.map((inv, idx) => {
                                                        const role = currentUser?.role?.toUpperCase();
                                                        const isCashier = role === 'THỦ QUỸ';
                                                        const isAcctUser = role === 'ACCOUNTANT' || (role?.startsWith('KẾ TOÁN') && role !== 'KẾ TOÁN THUẾ');
                                                        const disableEdit = isAcctUser && !inv.qs_approved;
                                                        const canDeleteTeamRow = role === 'ADMIN' || role === 'QS' || role === 'QS TRƯỞNG';
                                                         const canConfirmTransfer = isCashier || isAcctUser || role === 'ADMIN';
                                                         const canPostTransaction = isAcctUser || role === 'ADMIN';
                                                        const isZero = !parseFloat(inv.teamValue);
                                                        const isEmpty = !(parseFloat(inv.preTaxValue) || 0); // không có lũy kế kỳ này thì làm xám
                                                        const hideZeroInPrint = hideZeroRowsOnPrint && isZero;
                                                        const teamPdfUrl = inv.team_pdf_url || inv.pdf_url;

                                                        if (hideZeroVolumeTeamsView && isZero) return null;

                                                        return (
                                                        <tr id={"row-" + inv.id} key={inv.id} className={`hover:bg-slate-50 transition group border-l-4 ${hideZeroInPrint ? 'print:hidden' : ''} ${isEmpty ? 'border-l-slate-300 bg-slate-100' : `${color.rowBorder} bg-white`}`}>
                                                            <td className={`p-4 text-sm text-center font-medium ${isEmpty ? 'text-slate-400' : 'text-slate-500'}`}>{idx + 1}</td>
                                                            <td className={`p-4 text-sm font-bold whitespace-nowrap overflow-hidden text-ellipsis ${isEmpty ? 'text-slate-400' : 'text-slate-800'}`}>{inv.teamName || '-'}</td>
                                                            <td className={`p-4 text-sm text-center tabular-nums font-bold ${isEmpty ? 'text-slate-400' : 'text-emerald-600'}`}>{formatCurrency(parseFloat(inv.teamValue) || 0)}</td>
                                                            <td className={`p-4 text-sm text-center tabular-nums font-bold ${isEmpty ? 'text-slate-400' : 'text-purple-600'}`}>{formatCurrency(parseFloat(inv.periodAdvance) || 0)}</td>
                                                            <td className={`p-4 text-sm text-center tabular-nums font-bold ${isEmpty ? 'text-slate-400' : 'text-red-600'}`}>{formatCurrency(parseFloat(inv.deductionAmount) || 0)}</td>
                                                            <td className={`p-4 text-sm text-center tabular-nums font-medium ${isEmpty ? 'text-slate-400' : 'text-blue-600'}`}>{formatCurrency(parseFloat(inv.accumulatedAdvance) || 0)}</td>
                                                            <td className={`p-4 text-sm text-center tabular-nums font-bold ${isEmpty ? 'text-slate-400' : 'text-amber-600'}`}>{formatCurrency(parseFloat(inv.preTaxValue) || 0)}</td>
                                                            <td className={`p-4 text-sm text-center tabular-nums font-bold ${isEmpty ? 'text-slate-400' : 'text-indigo-600'}`}>{formatCurrency((parseFloat(inv.accumulatedAdvance) || 0) + (parseFloat(inv.preTaxValue) || 0))}</td>
                                                            {(() => {
                                                                const teamAccount = teamInfoList.find(t => t.team_name && inv.teamName && t.team_name.toLowerCase() === inv.teamName.toLowerCase());
                                                                const displayAccountName = inv.account_name || teamAccount?.account_name || '-';
                                                                const displayAccountNumber = inv.account_number || teamAccount?.account_number || '-';
                                                                const displayBankName = inv.bank_name || teamAccount?.bank_name || '-';
                                                                return (
                                                                    <>
                                                                        <td className={`p-4 text-sm text-center font-medium whitespace-nowrap overflow-hidden text-ellipsis ${isEmpty ? 'text-slate-400' : 'text-slate-600'}`}>{displayAccountName}</td>
                                                                        <td className={`p-4 text-sm text-center font-medium whitespace-nowrap ${isEmpty ? 'text-slate-400' : 'text-slate-600'}`}>{displayAccountNumber}</td>
                                                                        <td className={`p-4 text-sm text-center font-medium uppercase whitespace-nowrap overflow-hidden text-ellipsis ${isEmpty ? 'text-slate-400' : 'text-slate-600'}`}>{displayBankName}</td>
                                                                    </>
                                                                );
                                                            })()}
                                                            <td className={`p-4 text-sm text-center break-words ${isEmpty ? 'text-slate-400' : 'text-slate-500'}`} title={inv.note}>{inv.note || '-'}</td>
                                                            <td className={`p-4 text-sm text-center font-medium whitespace-nowrap print:hidden ${isEmpty ? 'text-slate-400' : 'text-slate-700'}`}>{inv.phase || '-'}</td>
                                                            
                                                            <td className="p-4 text-center print:hidden">
                                                                {inv.is_derived ? '-' : teamPdfUrl ? (
                                                                    <div className="flex items-center justify-center gap-1.5">
                                                                        <a href={normalizePdfUrl(teamPdfUrl)} target="_blank" rel="noopener noreferrer" className="p-1.5 bg-indigo-50 text-indigo-600 hover:bg-indigo-600 hover:text-white rounded-lg transition border border-indigo-100" title="Xem PDF">
                                                                            <Eye size={16} />
                                                                        </a>
                                                                        <button onClick={() => setConfirmDeletePdf(inv)} className="p-1.5 bg-rose-50 text-rose-600 hover:bg-rose-600 hover:text-white rounded-lg transition border border-rose-100" title="Xóa PDF">
                                                                            <Trash2 size={16} />
                                                                        </button>
                                                                    </div>
                                                                ) : (
                                                                    <div className="relative group/upload flex items-center justify-center">
                                                                        <input
                                                                            type="file"
                                                                            accept=".pdf,application/pdf"
                                                                            className="absolute inset-0 w-full h-full opacity-0 cursor-pointer z-10"
                                                                            onChange={(e) => handleUploadTeamPdf(e, inv)}
                                                                            disabled={uploadingPdfId === inv.id}
                                                                            title="Tải lên PDF"
                                                                        />
                                                                        <button className={`p-1.5 rounded-lg transition border ${uploadingPdfId === inv.id ? 'bg-slate-100 text-slate-400 border-slate-200' : 'bg-slate-50 text-slate-600 border-slate-200 group-hover/upload:bg-indigo-600 group-hover/upload:text-white group-hover/upload:border-indigo-600'}`} title="Tải lên PDF">
                                                                            <Upload size={16} className={uploadingPdfId === inv.id ? 'animate-bounce' : ''} />
                                                                        </button>
                                                                    </div>
                                                                )}
                                                            </td>
                                                            <td className="p-4 text-center print:hidden">
                                                                <div className="flex items-center justify-center gap-2">
                                                                    {(() => {
                                                                        const isPendingDelete = deleteRequests.some(r => r.original_table === 'expected_invoices' && r.record_id === inv.id);
                                                                        if (isPendingDelete) {
                                                                            return (
                                                                                <span className="px-2 py-0.5 text-[10px] font-bold bg-amber-50 text-amber-700 border border-amber-200 rounded whitespace-nowrap self-center">
                                                                                    Chờ xóa
                                                                                </span>
                                                                            );
                                                                        }
                                                                        return (
                                                                            <>
                                                                                <button 
                                                                                    onClick={() => !disableEdit && handleEdit(inv)} 
                                                                                    className={`p-1.5 rounded-lg transition border ${disableEdit ? 'text-slate-400 bg-slate-100 border-slate-200 cursor-not-allowed' : 'text-blue-500 hover:bg-blue-50 border-blue-200 bg-blue-50'}`} 
                                                                                    title={disableEdit ? 'Kế toán chỉ được sửa sau khi QS đã duyệt' : 'Sửa'}
                                                                                    disabled={disableEdit}
                                                                                >
                                                                                    <Edit2 size={16} />
                                                                                </button>
                                                                                {canDeleteTeamRow && !inv.is_derived && (
                                                                                    <button 
                                                                                        onClick={() => handleDeleteClick(inv)} 
                                                                                        className="p-1.5 text-red-500 hover:bg-red-50 rounded-lg transition border border-red-200 bg-red-50" 
                                                                                        title={(currentUser?.role?.toUpperCase() === 'ADMIN' || currentUser?.role?.toUpperCase() === 'QS TRƯỞNG') ? "Xóa" : "Đề nghị Xóa"}
                                                                                    >
                                                                                        <Trash2 size={16} />
                                                                                    </button>
                                                                                )}
                                                                            </>
                                                                        );
                                                                    })()}
                                                                    {activeSubTab === 'history_team' && (
                                                                        <div className="flex items-center justify-center">
                                                                            {!inv.cashier_approved ? (
                                                                                canConfirmTransfer && (
                                                                                    <button
                                                                                        onClick={() => {
                                                                                            setTransferInvoice(inv);
                                                                                            setTransferNote('');
                                                                                            setIsConfirmTransferModalOpen(true);
                                                                                        }}
                                                                                        className="px-2 py-1.5 text-blue-600 hover:bg-blue-50 rounded-lg transition border border-blue-200 bg-blue-50 whitespace-nowrap text-xs font-bold animate-pulse"
                                                                                        title="Xác nhận chuyển khoản ngân hàng"
                                                                                    >
                                                                                        Thanh toán
                                                                                    </button>
                                                                                )
                                                                            ) : (
                                                                                canPostTransaction ? (
                                                                                    transactions?.some(t => 
                                                                                        t.project_name === inv.projectName && 
                                                                                        t.recipient === inv.teamName && 
                                                                                        (t.note || '') === `Tạm ứng tổ đội - ${inv.teamName} - ${inv.payment_period}`
                                                                                    ) ? (
                                                                                        <span className="px-2 py-1.5 text-slate-400 bg-slate-100 rounded-lg border border-slate-200 whitespace-nowrap text-xs font-bold select-none cursor-not-allowed" title="Đã có giao dịch chi tương ứng trong Sổ quỹ">
                                                                                            Đã tạo T.Ứng
                                                                                        </span>
                                                                                    ) : (
                                                                                        <button 
                                                                                            onClick={() => {
                                                                                                const actualExpense = getActualTeamExpense(inv);
                                                                                                setAdvanceData({
                                                                                                    project_name: inv.projectName,
                                                                                                    recipient: inv.teamName,
                                                                                                    amount: actualExpense,
                                                                                                    payment_period: inv.payment_period,
                                                                                                    note: `Tạm ứng tổ đội - ${inv.teamName} - ${inv.payment_period}`,
                                                                                                    code: '622',
                                                                                                    corresponding_account: ''
                                                                                                });
                                                                                                setIsAdvanceModalOpen(true);
                                                                                            }}
                                                                                            className="px-2 py-1.5 text-orange-500 hover:bg-orange-50 rounded-lg transition border border-orange-200 bg-orange-50 whitespace-nowrap text-xs font-bold" 
                                                                                            title="Tạo Nhập liệu Tạm ứng"
                                                                                        >
                                                                                            Hạch toán
                                                                                        </button>
                                                                                    )
                                                                                ) : (
                                                                                    <span 
                                                                                        className="px-2 py-1 bg-emerald-50 text-emerald-700 border border-emerald-200 rounded-lg text-xs font-black cursor-help whitespace-nowrap"
                                                                                        title={`Thủ quỹ đã xác nhận chuyển khoản. Ghi chú: ${inv.cashier_note || 'Không có'}`}
                                                                                    >
                                                                                        Đã CK
                                                                                    </span>
                                                                                )
                                                                            )}
                                                                        </div>
                                                                    )}
                                                                </div>
                                                            </td>
                                                        </tr>
                                                        );
                                                    }) || null}
                                                </React.Fragment>
                                            )})}
                                            {!collapsedPhases[period] && (
                                                <tr className={`bg-indigo-50 border-y-2 border-indigo-300 shadow-[inset_0_1px_0_rgba(99,102,241,0.22),inset_0_-1px_0_rgba(99,102,241,0.22)] ${!hasPrintablePeriodRows ? 'print:hidden' : ''}`}>
                                                    <td></td>
                                                    <td className="p-4 font-black text-indigo-950 text-base uppercase text-left">TỔNG:</td>
                                                    <td className="p-4 text-base text-center tabular-nums font-black text-emerald-700">{formatCurrency(printablePeriodInvoices.reduce((sum, inv) => sum + (parseFloat(inv.teamValue) || 0), 0))}</td>
                                                    <td className="p-4 text-base text-center tabular-nums font-black text-purple-700">{formatCurrency(printablePeriodInvoices.reduce((sum, inv) => sum + (parseFloat(inv.periodAdvance) || 0), 0))}</td>
                                                    <td className="p-4 text-base text-center tabular-nums font-black text-red-600">{formatCurrency(printablePeriodInvoices.reduce((sum, inv) => sum + (parseFloat(inv.deductionAmount) || 0), 0))}</td>
                                                    <td className="p-4 text-base text-center tabular-nums font-black text-blue-700">{formatCurrency(periodInvoices.reduce((sum, inv) => sum + (parseFloat(inv.accumulatedAdvance) || 0), 0))}</td>
                                                    <td className="p-4 text-base text-center tabular-nums font-black text-amber-600">{formatCurrency(printablePeriodInvoices.reduce((sum, inv) => sum + (parseFloat(inv.preTaxValue) || 0), 0))}</td>
                                                    <td className="p-4 text-base text-center tabular-nums font-black text-indigo-700">{formatCurrency(periodInvoices.reduce((sum, inv) => sum + getAccumulatedToDate(inv), 0))}</td>
                                                    <td></td>
                                                    <td></td>
                                                    <td></td>
                                                    <td></td>
                                                    <td className="print:hidden"></td>
                                                    <td className="p-4 text-center print:hidden">
                                                        {periodInvoices.find(inv => inv.project_pdf_url)?.project_pdf_url ? (
                                                            <div className="flex items-center justify-center gap-1.5">
                                                                <a href={periodInvoices.find(inv => inv.project_pdf_url)?.project_pdf_url} target="_blank" rel="noopener noreferrer" className="p-1.5 bg-indigo-50 text-indigo-600 hover:bg-indigo-600 hover:text-white rounded-lg transition border border-indigo-100" title="Xem PDF tổng">
                                                                    <Eye size={16} />
                                                                </a>
                                                                <button onClick={() => setConfirmDeleteProjectPdf({ projectName: null, period, pdfUrl: periodInvoices.find(inv => inv.project_pdf_url)?.project_pdf_url })} className="p-1.5 bg-rose-50 text-rose-600 hover:bg-rose-600 hover:text-white rounded-lg transition border border-rose-100" title="Xóa PDF tổng">
                                                                    <Trash2 size={16} />
                                                                </button>
                                                            </div>
                                                        ) : (
                                                            <div className="relative group/upload flex items-center justify-center">
                                                                <input type="file" accept=".pdf,application/pdf" className="absolute inset-0 w-full h-full opacity-0 cursor-pointer z-10" onChange={(e) => handleUploadProjectPdf(e, null, period)} disabled={uploadingProjectPdfKey === `null__${period}`} title="Tải lên PDF tổng" />
                                                                <button className={`p-1.5 rounded-lg transition border ${uploadingProjectPdfKey === `null__${period}` ? 'bg-slate-100 text-slate-400 border-slate-200' : 'bg-slate-50 text-slate-600 border-slate-200 group-hover/upload:bg-indigo-600 group-hover/upload:text-white group-hover/upload:border-indigo-600'}`} title="Tải lên PDF tổng">
                                                                    <Upload size={16} className={uploadingProjectPdfKey === `null__${period}` ? 'animate-bounce' : ''} />
                                                                </button>
                                                            </div>
                                                        )}
                                                    </td>
                                                    <td className="print:hidden"></td>
                                                </tr>
                                            )}
                                        </React.Fragment>
                                        );
                                    })
                                ) : (
                                    (() => {
                                        const issuedInvoices = filteredInvoices.filter(inv => {
                                            return hasExpectedInvoiceNo(inv);
                                        });
                                        const unissuedInvoices = filteredInvoices.filter(inv => {
                                            return !hasExpectedInvoiceNo(inv);
                                        });

                                        const sumPreIssued = issuedInvoices.reduce((sum, inv) => {
                                            const info = getInvoiceInfoFromIncomes(incomes, inv.projectName, inv.phase);
                                            return sum + ((parseFloat(inv.preTaxValue) || 0) || info.preTaxValue);
                                        }, 0);
                                        const sumVatIssued = issuedInvoices.reduce((sum, inv) => {
                                            const info = getInvoiceInfoFromIncomes(incomes, inv.projectName, inv.phase);
                                            return sum + ((parseFloat(inv.vatAmount) || 0) || info.vatAmount);
                                        }, 0);
                                        const sumPostIssued = issuedInvoices.reduce((sum, inv) => {
                                            const info = getInvoiceInfoFromIncomes(incomes, inv.projectName, inv.phase);
                                            return sum + ((parseFloat(inv.postTaxValue) || 0) || info.postTaxValue);
                                        }, 0);

                                        const sumPreUnissued = unissuedInvoices.reduce((sum, inv) => {
                                            const info = getInvoiceInfoFromIncomes(incomes, inv.projectName, inv.phase);
                                            return sum + ((parseFloat(inv.preTaxValue) || 0) || info.preTaxValue);
                                        }, 0);
                                        const sumVatUnissued = unissuedInvoices.reduce((sum, inv) => {
                                            const info = getInvoiceInfoFromIncomes(incomes, inv.projectName, inv.phase);
                                            return sum + ((parseFloat(inv.vatAmount) || 0) || info.vatAmount);
                                        }, 0);
                                        const sumPostUnissued = unissuedInvoices.reduce((sum, inv) => {
                                            const info = getInvoiceInfoFromIncomes(incomes, inv.projectName, inv.phase);
                                            return sum + ((parseFloat(inv.postTaxValue) || 0) || info.postTaxValue);
                                        }, 0);

                                        const sumPreTotal = filteredInvoices.reduce((sum, inv) => {
                                            const info = getInvoiceInfoFromIncomes(incomes, inv.projectName, inv.phase);
                                            return sum + ((parseFloat(inv.preTaxValue) || 0) || info.preTaxValue);
                                        }, 0);
                                        const sumVatTotal = filteredInvoices.reduce((sum, inv) => {
                                            const info = getInvoiceInfoFromIncomes(incomes, inv.projectName, inv.phase);
                                            return sum + ((parseFloat(inv.vatAmount) || 0) || info.vatAmount);
                                        }, 0);
                                        const sumPostTotal = filteredInvoices.reduce((sum, inv) => {
                                            const info = getInvoiceInfoFromIncomes(incomes, inv.projectName, inv.phase);
                                            return sum + ((parseFloat(inv.postTaxValue) || 0) || info.postTaxValue);
                                        }, 0);

                                        const renderRow = (inv, idx) => {
                                            const info = getInvoiceInfoFromIncomes(incomes, inv.projectName, inv.phase);
                                            const displayInvoiceNo = inv.invoice_no || '';
                                            const displayInvoiceDate = inv.invoice_date || (hasExpectedInvoiceNo(inv) ? info.invoice_date : '');
                                            const preTax = (parseFloat(inv.preTaxValue) || 0) || info.preTaxValue;
                                            const vat = (parseFloat(inv.vatAmount) || 0) || info.vatAmount;
                                            const postTax = (parseFloat(inv.postTaxValue) || 0) || info.postTaxValue;
                                            const isAuthorizer = currentUser?.role?.toUpperCase() === 'ADMIN';

                                            return (
                                                <tr key={inv.id} className="hover:bg-slate-50 transition group">
                                                    <td className="p-4 text-sm text-center text-slate-500 font-medium">{idx + 1}</td>
                                                    <td 
                                                        className="p-4 text-sm font-bold text-slate-800 cursor-pointer hover:text-indigo-600 hover:underline"
                                                        onDoubleClick={() => onNavigateToProject && onNavigateToProject(inv.projectName)}
                                                        title="Click đúp để xem chi tiết công trình"
                                                    >
                                                        {inv.projectName}
                                                    </td>
                                                    <td className="p-4 text-sm text-slate-600 font-bold text-center">{formatInvoiceDateForDisplay(displayInvoiceDate)}</td>
                                                    <td className="p-4 text-sm font-black text-slate-700 text-center tabular-nums">{formatCurrency(preTax)}</td>
                                                    <td className="p-4 text-sm font-black text-red-500 text-center tabular-nums">{formatCurrency(vat)}</td>
                                                    <td className="p-4 text-sm font-black text-emerald-600 text-center tabular-nums">{formatCurrency(postTax)} VNĐ</td>
                                                    <td className="p-4 text-sm text-slate-600 font-medium text-center">{inv.phase}</td>
                                                    <td className="p-4 text-sm text-center">
                                                        {displayInvoiceNo ? (
                                                            <span className="font-bold text-slate-700">{displayInvoiceNo}</span>
                                                        ) : (
                                                            <span className="font-black text-amber-700">Chưa xuất hóa đơn</span>
                                                        )}
                                                    </td>
                                                    <td className="p-4 text-sm text-slate-500 text-center truncate" title={inv.note}>{inv.note}</td>
                                                    <td className="p-4 text-center print:hidden">
                                                        <div className="flex items-center justify-center gap-2">
                                                            {(() => {
                                                                const isPendingDelete = deleteRequests.some(r => r.original_table === 'expected_invoices' && r.record_id === inv.id);
                                                                if (isPendingDelete) {
                                                                    return (
                                                                        <span className="px-2 py-0.5 text-[10px] font-bold bg-amber-50 text-amber-700 border border-amber-200 rounded whitespace-nowrap">
                                                                            Chờ xóa
                                                                        </span>
                                                                    );
                                                                }
                                                                return (
                                                                    <>
                                                                        <button onClick={() => handleEdit(inv)} className="p-1.5 text-blue-500 hover:bg-blue-50 rounded-lg transition border border-blue-200 bg-blue-50" title="Sửa"><Edit2 size={16} /></button>
                                                                        {(isAuthorizer || true) && (
                                                                            <button 
                                                                                onClick={() => handleDeleteClick(inv)} 
                                                                                className="p-1.5 text-red-500 hover:bg-red-50 rounded-lg transition border border-red-200 bg-red-50" 
                                                                                title={isAuthorizer ? "Xóa" : "Đề nghị Xóa"}
                                                                            >
                                                                                <Trash2 size={16} />
                                                                            </button>
                                                                        )}
                                                                    </>
                                                                );
                                                            })()}
                                                        </div>
                                                    </td>
                                                </tr>
                                            );
                                        };

                                        return (
                                            <>
                                                {/* HAS ISSUED INVOICES */}
                                                {issuedInvoices.map((inv, idx) => renderRow(inv, idx))}
                                                {issuedInvoices.length > 0 && (
                                                    <tr className="bg-emerald-50/90 border-y-2 border-emerald-300 shadow-sm">
                                                        <td colSpan="3" className="p-4 text-sm font-black text-emerald-950 text-right uppercase">
                                                            TỔNG CỘNG ĐÃ XUẤT HĐ ({issuedInvoices.length}):
                                                        </td>
                                                        <td className="p-4 text-sm font-black text-slate-800 text-center tabular-nums">{formatCurrency(sumPreIssued)}</td>
                                                        <td className="p-4 text-sm font-black text-red-500 text-center tabular-nums">{formatCurrency(sumVatIssued)}</td>
                                                        <td className="p-4 text-sm font-black text-emerald-600 text-center tabular-nums">{formatCurrency(sumPostIssued)} VNĐ</td>
                                                        <td colSpan="4"></td>
                                                    </tr>
                                                )}

                                                {/* UNISSUED INVOICES */}
                                                {unissuedInvoices.map((inv, idx) => renderRow(inv, issuedInvoices.length + idx))}
                                                {unissuedInvoices.length > 0 && (
                                                    <tr className="bg-amber-50/90 border-y-2 border-amber-300 shadow-sm">
                                                        <td colSpan="3" className="p-4 text-sm font-black text-amber-950 text-right uppercase">
                                                            TỔNG CỘNG CHƯA XUẤT HĐ ({unissuedInvoices.length}):
                                                        </td>
                                                        <td className="p-4 text-sm font-black text-slate-800 text-center tabular-nums">{formatCurrency(sumPreUnissued)}</td>
                                                        <td className="p-4 text-sm font-black text-red-500 text-center tabular-nums">{formatCurrency(sumVatUnissued)}</td>
                                                        <td className="p-4 text-sm font-black text-emerald-600 text-center tabular-nums">{formatCurrency(sumPostUnissued)} VNĐ</td>
                                                        <td colSpan="4"></td>
                                                    </tr>
                                                )}

                                                {/* GRAND TOTAL */}
                                                <tr className="bg-slate-200/90 border-t-2 border-slate-400 font-black shadow-inner">
                                                    <td colSpan="3" className="p-4 text-sm font-black text-slate-900 text-right uppercase">
                                                        TỔNG CỘNG TẤT CẢ ({filteredInvoices.length}):
                                                    </td>
                                                    <td className="p-4 text-sm font-black text-slate-950 text-center tabular-nums">{formatCurrency(sumPreTotal)}</td>
                                                    <td className="p-4 text-sm font-black text-red-600 text-center tabular-nums">{formatCurrency(sumVatTotal)}</td>
                                                    <td className="p-4 text-sm font-black text-emerald-700 text-center tabular-nums">{formatCurrency(sumPostTotal)} VNĐ</td>
                                                    <td colSpan="4"></td>
                                                </tr>
                                            </>
                                        );
                                    })()
                                )
                            )}
                            {activeSubTab === 'customer_debt' && filteredCustomerDebts.length > 0 && (
                                <tr className={`bg-slate-100 border-t-2 border-slate-300 ${printableFilteredCustomerDebts.length === 0 ? 'print:hidden' : ''}`}>
                                    {visibleCustomerDebtColumns.map(col => {
                                        const totalClass = `p-4 text-sm ${col.cellClassName || ''}`;
                                        if (col.key === 'name') {
                                            return <td key={col.key} className="p-4 text-center text-sm font-black text-slate-800 uppercase">Tổng cộng:</td>;
                                        }
                                        if (col.key === 'expected') {
                                            return <td key={col.key} className={totalClass}>{formatCurrency(printableFilteredCustomerDebts.reduce((sum, d) => sum + d.expected, 0))} VNĐ</td>;
                                        }
                                        if (col.key === 'actual') {
                                            return <td key={col.key} className={totalClass}>{formatCurrency(printableFilteredCustomerDebts.reduce((sum, d) => sum + d.actual, 0))} VNĐ</td>;
                                        }
                                        if (col.key === 'remaining') {
                                            return <td key={col.key} className={totalClass}>{formatCurrency(printableFilteredCustomerDebts.reduce((sum, d) => sum + d.remaining, 0))} VNĐ</td>;
                                        }
                                        return <td key={col.key} className="p-4"></td>;
                                    })}
                                </tr>
                            )}
                        </tbody>
                    </table>
                    <div className="expected-print-signatures hidden">
                        <div className="expected-print-signature-box">
                            <div className="expected-print-signature-title">QS</div>
                            <div className="expected-print-signature-space"></div>
                        </div>
                        <div className="expected-print-signature-box">
                            <div className="expected-print-signature-title">KẾ TOÁN</div>
                            <div className="expected-print-signature-space"></div>
                        </div>
                        <div className="expected-print-signature-box">
                            <div className="expected-print-signature-title">GIÁM ĐỐC</div>
                            <div className="expected-print-signature-space"></div>
                        </div>
                    </div>
                    </div>
                </div>
            </div>
            )}
            
            <ConfirmModal
                isOpen={!!confirmDeleteId}
                title="Xác nhận xóa"
                message="Bạn có chắc chắn muốn xóa dữ liệu này? Hành động này không thể hoàn tác."
                type="danger"
                onConfirm={confirmDelete}
                onCancel={() => setConfirmDeleteId(null)}
            />

            <ConfirmModal
                isOpen={!!requestDeleteInvoice}
                title="Đề nghị xóa hóa đơn dự kiến"
                message={`Gửi đề nghị admin/QS trưởng xóa dòng dự kiến ${requestDeleteInvoice?.projectName || ''} - ${requestDeleteInvoice?.phase || ''}.`}
                type="info"
                confirmText="Gửi đề nghị"
                requireReason={true}
                reasonLabel="Lý do đề nghị xóa"
                reasonPlaceholder="Ví dụ: nhập sai kỳ, sai tổ đội, trùng dòng..."
                onConfirm={submitDeleteRequest}
                onCancel={() => setRequestDeleteInvoice(null)}
            />

            <ConfirmModal
                isOpen={!!confirmDeletePdf}
                title="Xóa PDF"
                message="Bạn có chắc chắn muốn xóa file PDF này khỏi dòng tổ đội không?"
                confirmText="Xóa PDF"
                type="danger"
                onConfirm={() => confirmDeletePdf && handleDeleteTeamPdf(confirmDeletePdf)}
                onCancel={() => setConfirmDeletePdf(null)}
            />

            <ConfirmModal
                isOpen={!!confirmDeleteProjectPdf}
                title="Xóa PDF tổng công trình"
                message="Bạn có chắc chắn muốn xóa file PDF tổng công trình này không?"
                confirmText="Xóa PDF"
                type="danger"
                onConfirm={() => confirmDeleteProjectPdf && handleDeleteProjectPdf(confirmDeleteProjectPdf.projectName, confirmDeleteProjectPdf.period, confirmDeleteProjectPdf.pdfUrl)}
                onCancel={() => setConfirmDeleteProjectPdf(null)}
            />

            <ConfirmModal
                isOpen={isDeleteAllConfirmOpen}
                title="Xóa toàn bộ dữ liệu"
                message={`Bạn có chắc chắn muốn xóa tất cả ${deleteAllTargetInvoices.length} dòng dữ liệu trong tab/bộ lọc hiện tại? Ô tìm kiếm sẽ không làm lệch phạm vi xóa. Hành động này cực kỳ nguy hiểm và không thể hoàn tác!`}
                type="danger"
                requirePassword={true}
                onConfirm={confirmDeleteAll}
                onCancel={() => setIsDeleteAllConfirmOpen(false)}
            />

            <ConfirmModal
                isOpen={!!confirmPeriodAction}
                title={
                    confirmPeriodAction?.type === 'APPROVE_QS' ? 'Xác nhận duyệt (QS)' :
                    confirmPeriodAction?.type === 'APPROVE_KT' ? 'Xác nhận duyệt (Kế Toán)' :
                    confirmPeriodAction?.type === 'REVERT_QS' ? 'Xác nhận hoàn tác (QS)' :
                    'Xác nhận hoàn tác (Kế Toán)'
                }
                message={
                    confirmPeriodAction?.type === 'APPROVE_QS' ? `Bạn có chắc chắn muốn DUYỆT toàn bộ kỳ thanh toán ${confirmPeriodAction?.period} với tư cách QS không? Kế toán sẽ nhìn thấy sau khi bạn duyệt.` :
                    confirmPeriodAction?.type === 'APPROVE_KT' ? `Bạn có chắc chắn muốn DUYỆT toàn bộ kỳ thanh toán ${confirmPeriodAction?.period} với tư cách Kế Toán không? Kỳ này sẽ chuyển sang Lịch sử chi.` :
                    `Bạn có chắc chắn muốn HOÀN TÁC toàn bộ kỳ thanh toán ${confirmPeriodAction?.period} không?`
                }
                type={confirmPeriodAction?.type?.includes('REVERT') ? 'warning' : 'info'}
                confirmText={confirmPeriodAction?.type?.includes('REVERT') ? 'Hoàn tác' : 'Duyệt kỳ này'}
                onConfirm={() => executePeriodToggle(confirmPeriodAction)}
                onCancel={() => setConfirmPeriodAction(null)}
            />

            {isClonePeriodModalOpen && (
                <div className="fixed inset-0 bg-slate-900/50 backdrop-blur-sm z-50 flex items-center justify-center p-4 animate-in fade-in duration-200">
                    <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-lg overflow-hidden animate-in zoom-in-95 duration-200">
                        <div className="bg-slate-900 px-6 py-4 flex justify-between items-center">
                            <h3 className="text-white font-bold text-lg flex items-center gap-2"><Copy size={20} /> Thêm kỳ thanh toán mới</h3>
                            <button onClick={() => { setIsClonePeriodModalOpen(false); setCloneSourcePeriod(ALL_ACCUMULATED_TEAMS); setCloneTargetPeriod(''); }} className="text-slate-400 hover:text-white transition"><X /></button>
                        </div>
                        <div className="p-6 space-y-4">
                            <div className="bg-blue-50 border border-blue-200 p-4 rounded-xl text-sm text-blue-800 mb-2">
                                <p className="font-bold mb-1">Quy tắc:</p>
                                <ul className="list-disc pl-5 space-y-1">
                                    <li>Lũy kế kỳ trước = Lũy kế đến nay gần nhất của từng tổ đội.</li>
                                    <li>Lũy kế kỳ này, Thu lại đội, Tạm ứng = 0 để nhập tay.</li>
                                    <li>Nhập tên kỳ đang làm để bổ sung các đội còn thiếu (không tạo trùng).</li>
                                </ul>
                            </div>
                            <div>
                                <label className="block text-sm font-black text-slate-900 mb-2">Lấy danh sách tổ đội từ *</label>
                                <select 
                                    value={cloneSourcePeriod}
                                    onChange={(e) => setCloneSourcePeriod(e.target.value)}
                                    className="w-full bg-slate-50 border-2 border-slate-200 rounded-xl px-4 py-3 text-sm font-bold text-slate-900 outline-none focus:border-indigo-500 transition"
                                >
                                    <option value={ALL_ACCUMULATED_TEAMS}>Tất cả đội đã có lũy kế ({getLatestAccumulatedByTeam(linkedInvoices, cloneTargetPeriod.trim()).size} đội)</option>
                                    {allExistingPeriods.map(p => <option key={p} value={p}>Chỉ các đội trong kỳ {p}</option>)}
                                </select>
                            </div>
                            <div>
                                <label className="block text-sm font-black text-slate-900 mb-2">Nhập tên/ngày cho kỳ thanh toán *</label>
                                <input 
                                    type="text" 
                                    value={cloneTargetPeriod}
                                    onChange={(e) => setCloneTargetPeriod(e.target.value)}
                                    className="w-full bg-slate-50 border-2 border-slate-200 rounded-xl px-4 py-3 text-sm font-bold text-slate-900 outline-none focus:border-indigo-500 transition"
                                    placeholder="Ví dụ: 15/07/2026..."
                                />
                            </div>
                            <div className="flex justify-end gap-3 pt-4 mt-2 border-t border-slate-100">
                                <button 
                                    onClick={() => { setIsClonePeriodModalOpen(false); setCloneSourcePeriod(ALL_ACCUMULATED_TEAMS); setCloneTargetPeriod(''); }} 
                                    className="px-6 py-2.5 rounded-xl font-bold text-slate-500 hover:bg-slate-100 transition"
                                >
                                    Hủy
                                </button>
                                <button 
                                    onClick={() => handleClonePeriod(cloneSourcePeriod, cloneTargetPeriod)} 
                                    disabled={!cloneSourcePeriod || !cloneTargetPeriod || cloneTargetPeriod.trim() === ''}
                                    className="bg-indigo-600 hover:bg-indigo-700 text-white px-6 py-2.5 rounded-xl font-bold transition flex items-center gap-2 shadow-lg disabled:opacity-50 disabled:cursor-not-allowed"
                                >
                                    <CheckCircle2 size={18} /> Xác nhận Thêm
                                </button>
                            </div>
                        </div>
                    </div>
                </div>
            )}

            {deletePeriodState.isOpen && (
                <div className="fixed inset-0 bg-slate-900/50 backdrop-blur-sm z-50 flex items-center justify-center p-4 animate-in fade-in duration-200">
                    <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-md overflow-hidden animate-in zoom-in-95 duration-200">
                        <div className="bg-red-600 px-6 py-4 flex justify-between items-center">
                            <h3 className="text-white font-bold text-lg flex items-center gap-2"><Trash2 size={20} /> Xác nhận xóa kỳ thanh toán</h3>
                            <button onClick={() => setDeletePeriodState(prev => ({...prev, isOpen: false}))} className="text-red-200 hover:text-white transition"><X /></button>
                        </div>
                        <div className="p-6 space-y-4">
                            <p className="text-slate-600">Bạn đang yêu cầu <b>XÓA TOÀN BỘ</b> hóa đơn trong kỳ <b>&quot;{deletePeriodState.periodName}&quot;</b>.</p>
                            <div className="bg-red-50 text-red-800 p-4 rounded-xl text-sm border border-red-200">
                                <b>Cảnh báo:</b> Hành động này sẽ xóa vĩnh viễn dữ liệu của kỳ này và không thể phục hồi!
                            </div>
                            <div>
                                <label className="block text-sm font-black text-slate-900 mb-2">Vui lòng nhập mật khẩu tài khoản để xác nhận *</label>
                                <input 
                                    type="password" 
                                    value={deletePeriodState.password}
                                    onChange={(e) => setDeletePeriodState(prev => ({...prev, password: e.target.value, error: ''}))}
                                    onKeyDown={(e) => { if (e.key === 'Enter') confirmDeletePeriod(); }}
                                    className="w-full bg-slate-50 border-2 border-slate-200 rounded-xl px-4 py-3 text-sm font-bold text-slate-900 outline-none focus:border-red-500 transition"
                                    placeholder="Nhập mật khẩu của bạn..."
                                    autoFocus
                                />
                                {deletePeriodState.error && <p className="text-red-500 text-sm mt-2 font-bold">{deletePeriodState.error}</p>}
                            </div>
                            <div className="flex justify-end gap-3 pt-4 mt-2 border-t border-slate-100">
                                <button 
                                    onClick={() => setDeletePeriodState(prev => ({...prev, isOpen: false}))} 
                                    className="px-6 py-2.5 rounded-xl font-bold text-slate-500 hover:bg-slate-100 transition"
                                >
                                    Hủy
                                </button>
                                <button 
                                    onClick={confirmDeletePeriod} 
                                    className="bg-red-600 hover:bg-red-700 text-white px-6 py-2.5 rounded-xl font-bold transition flex items-center gap-2 shadow-lg"
                                >
                                    <Trash2 size={18} /> Xác nhận Xóa
                                </button>
                            </div>
                        </div>
                    </div>
                </div>
            )}

            {isConfirmTransferModalOpen && transferInvoice && (
                <div className="fixed inset-0 bg-slate-900/70 backdrop-blur-sm z-[1000] flex items-center justify-center p-4">
                    <div className="bg-white rounded-3xl shadow-2xl max-w-lg w-full overflow-hidden animate-in zoom-in-95">
                        <header className="bg-slate-900 text-white p-4 flex justify-between items-center">
                            <h3 className="font-black flex items-center gap-2 text-lg"><Coins size={20}/> Thanh Toán Phiếu</h3>
                            <button onClick={() => { setIsConfirmTransferModalOpen(false); setTransferInvoice(null); setTransferNote(''); }} className="text-slate-400 hover:text-white transition"><X/></button>
                        </header>
                        <div className="p-6 flex flex-col items-center">
                            <div className="w-full bg-slate-50 rounded-2xl p-4 mb-4 border border-slate-100 space-y-2">
                                <div className="flex justify-between items-center pb-2 border-b border-slate-200 border-dashed">
                                    <span className="text-slate-500 font-bold text-xs uppercase">Số tiền</span>
                                    <span className="font-black text-lg text-slate-800">{formatCurrency(parseFloat(transferInvoice.teamValue) || 0)} VNĐ</span>
                                </div>
                                <div className="flex justify-between items-center pb-2 border-b border-slate-200 border-dashed">
                                    <span className="text-slate-500 font-bold text-xs uppercase">Người lập</span>
                                    <span className="font-bold text-sm text-slate-700 uppercase">{transferInvoice.created_by || currentUser?.username || '-'}</span>
                                </div>
                                <div className="flex justify-between items-center pb-2 border-b border-slate-200 border-dashed">
                                    <span className="text-slate-500 font-bold text-xs uppercase">Công trình</span>
                                    <span className="font-bold text-sm text-slate-700 uppercase">{transferInvoice.projectName || '-'}</span>
                                </div>
                                <div className="flex justify-between items-center">
                                    <span className="text-slate-500 font-bold text-xs uppercase">Người nhận</span>
                                    <span className="font-bold text-sm text-slate-700 uppercase">{transferInvoice.account_name || transferInvoice.teamName || '-'}</span>
                                </div>
                            </div>
                            
                            {transferInvoice.bank_name && transferInvoice.account_number ? (
                                <div className="p-2 bg-slate-50 rounded-2xl border-2 border-dashed border-slate-200 mb-6">
                                    <img 
                                        src={`https://img.vietqr.io/image/${getBankCodeForQR(transferInvoice.bank_name)}-${transferInvoice.account_number.trim()}-compact2.png?amount=${parseFloat(transferInvoice.teamValue) || 0}&accountName=${encodeURIComponent(transferInvoice.account_name || '')}`} 
                                        alt="VietQR" 
                                        className="w-[320px] h-[320px] object-contain rounded-xl bg-white mx-auto" 
                                    />
                                </div>
                            ) : (
                                <div className="text-sm text-red-500 font-bold p-3 mb-6">
                                    Không tìm thấy thông tin tài khoản ngân hàng để tạo QR!
                                </div>
                            )}
                            
                            <div className="w-full space-y-3">
                                <button 
                                    onClick={handleConfirmTransfer}
                                    className="w-full bg-emerald-600 text-white py-3.5 rounded-xl font-black shadow-lg shadow-emerald-600/20 hover:bg-emerald-700 hover:-translate-y-0.5 transition-all flex justify-center items-center gap-2"
                                >
                                    <CheckCircle2 size={20} /> XÁC NHẬN ĐÃ CHUYỂN KHOẢN
                                </button>
                                <button 
                                    onClick={() => { setIsConfirmTransferModalOpen(false); setTransferInvoice(null); setTransferNote(''); }}
                                    className="w-full py-2.5 text-slate-500 font-bold hover:bg-slate-50 rounded-xl transition"
                                >
                                    Đóng lại
                                </button>
                            </div>
                        </div>
                    </div>
                </div>
            )}

            {isBulkAddModalOpen && (
                <div className="fixed inset-0 bg-slate-900/50 backdrop-blur-sm z-50 flex items-center justify-center p-4 animate-in fade-in duration-200">
                    <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-md overflow-hidden animate-in zoom-in-95 duration-200">
                        <div className="bg-indigo-600 px-6 py-4 flex justify-between items-center">
                            <h3 className="text-white font-bold text-lg flex items-center gap-2"><Plus size={20} /> Thêm HĐ Dự kiến theo ngày HĐ</h3>
                            <button onClick={() => { setIsBulkAddModalOpen(false); setBulkAddMonth(''); }} className="text-indigo-200 hover:text-white transition"><X /></button>
                        </div>
                        <div className="p-6 space-y-4">
                            <p className="text-slate-600">Hệ thống quét theo ngày HĐ. Ngày TT/ngày hạch toán chỉ dùng để xem, không dùng để lọc HĐ dự kiến.</p>
                            <div>
                                <label className="block text-sm font-black text-slate-900 mb-2">Chọn tháng theo ngày HĐ *</label>
                                <input 
                                    type="month" 
                                    value={bulkAddMonth}
                                    onChange={(e) => setBulkAddMonth(e.target.value)}
                                    className="w-full bg-slate-50 border-2 border-slate-200 rounded-xl px-4 py-3 text-sm font-bold text-slate-900 outline-none focus:border-indigo-500 transition"
                                />
                            </div>
                            <div className="flex justify-end gap-3 pt-4 mt-2 border-t border-slate-100">
                                <button 
                                    onClick={() => { setIsBulkAddModalOpen(false); setBulkAddMonth(''); }} 
                                    className="px-6 py-2.5 rounded-xl font-bold text-slate-500 hover:bg-slate-100 transition"
                                >
                                    Hủy
                                </button>
                                <button 
                                onClick={handleBulkAddByMonthV2}
                                    disabled={!bulkAddMonth}
                                    className="bg-indigo-600 hover:bg-indigo-700 text-white px-6 py-2.5 rounded-xl font-bold transition flex items-center gap-2 shadow-lg disabled:opacity-50 disabled:cursor-not-allowed"
                                >
                                    <CheckCircle2 size={18} /> Xác nhận Thêm
                                </button>
                            </div>
                        </div>
                    </div>
                </div>
            )}

            {isAdvanceModalOpen && advanceData && (
                <div className="fixed inset-0 bg-slate-900/50 backdrop-blur-sm z-50 flex items-center justify-center p-4 animate-in fade-in duration-200">
                    <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-lg overflow-hidden animate-in zoom-in-95 duration-200">
                        <div className="bg-slate-900 px-6 py-4 flex justify-between items-center">
                            <h3 className="text-white font-bold text-lg flex items-center gap-2">Tạo Giao Dịch Tạm Ứng</h3>
                            <button onClick={() => { setIsAdvanceModalOpen(false); setAdvanceData(null); }} className="text-slate-400 hover:text-white transition"><X /></button>
                        </div>
                        <div className="p-6 space-y-4">
                            <div>
                                <label className="block text-sm font-black text-slate-900 mb-2">Công trình</label>
                                <input type="text" value={advanceData.project_name} readOnly className="w-full bg-slate-100 border border-slate-200 rounded-xl px-4 py-2 text-sm font-bold text-slate-600 outline-none cursor-not-allowed" />
                            </div>
                            <div>
                                <label className="block text-sm font-black text-slate-900 mb-2">Người nhận (Tổ đội)</label>
                                <input type="text" value={advanceData.recipient} onChange={(e) => setAdvanceData({...advanceData, recipient: e.target.value})} className="w-full bg-slate-50 border-2 border-slate-200 rounded-xl px-4 py-2 text-sm font-bold text-slate-900 outline-none focus:border-indigo-500 transition" />
                            </div>
                            <div>
                                <label className="block text-sm font-black text-slate-900 mb-2">Số thực chi hạch toán (CHI)</label>
                                <input type="text" value={advanceData.amount ? formatCurrency(advanceData.amount) : ''} onChange={(e) => setAdvanceData({...advanceData, amount: parseVietnameseNumber(e.target.value)})} className="w-full bg-slate-50 border-2 border-slate-200 rounded-xl px-4 py-2 text-sm font-black text-orange-600 outline-none focus:border-indigo-500 transition" />
                            </div>
                            <div className="grid grid-cols-2 gap-4">
                                <div>
                                    <label className="block text-sm font-black text-slate-900 mb-2">Mã chi phí (Nợ)</label>
                                    <input type="text" value={advanceData.code} onChange={(e) => setAdvanceData({...advanceData, code: e.target.value})} className="w-full bg-slate-50 border-2 border-slate-200 rounded-xl px-4 py-2 text-sm font-bold text-slate-900 outline-none focus:border-indigo-500 transition" placeholder="VD: 622" />
                                </div>
                                <div>
                                    <label className="block text-sm font-black text-slate-900 mb-2">Tài khoản đối ứng (Có)</label>
                                    <input type="text" value={advanceData.corresponding_account} onChange={(e) => setAdvanceData({...advanceData, corresponding_account: e.target.value})} className="w-full bg-slate-50 border-2 border-slate-200 rounded-xl px-4 py-2 text-sm font-bold text-slate-900 outline-none focus:border-indigo-500 transition" placeholder="VD: 1111 - Tiền mặt" />
                                </div>
                            </div>
                            <div>
                                <label className="block text-sm font-black text-slate-900 mb-2">Ghi chú</label>
                                <input type="text" value={advanceData.note} onChange={(e) => setAdvanceData({...advanceData, note: e.target.value})} className="w-full bg-slate-50 border-2 border-slate-200 rounded-xl px-4 py-2 text-sm font-bold text-slate-900 outline-none focus:border-indigo-500 transition" />
                            </div>
                            <div className="bg-blue-50 border border-blue-200 p-4 rounded-xl text-sm text-blue-800">
                                Giao dịch này sẽ được tự động ghi nhận vào <b>Sổ Thu/Chi</b> với loại hình là <b>CHI</b>.
                            </div>
                            <div className="flex justify-end gap-3 pt-4 mt-2 border-t border-slate-100">
                                <button onClick={() => { setIsAdvanceModalOpen(false); setAdvanceData(null); }} className="px-6 py-2.5 rounded-xl font-bold text-slate-500 hover:bg-slate-100 transition">Hủy</button>
                                <button 
                                    onClick={() => {
                                        if (onAddTransaction) {
                                            onAddTransaction('EXPENSE', {
                                                project_name: advanceData.project_name,
                                                accounting_date: new Date().toISOString().split('T')[0],
                                                recipient: advanceData.recipient,
                                                code: advanceData.code || '',
                                                corresponding_account: advanceData.corresponding_account || '',
                                                debit: advanceData.amount,
                                                note: advanceData.note
                                            });
                                            setIsAdvanceModalOpen(false);
                                            setAdvanceData(null);
                                        }
                                    }} 
                                    className="bg-orange-600 hover:bg-orange-700 text-white px-6 py-2.5 rounded-xl font-bold transition shadow-lg"
                                >
                                    Xác nhận Tạo
                                </button>
                            </div>
                        </div>
                    </div>
                </div>
            )}

            {isTeamInfoFormOpen && (
                <div className="fixed inset-0 bg-slate-900/50 backdrop-blur-sm z-50 flex items-center justify-center p-4 animate-in fade-in duration-200">
                    <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-2xl overflow-hidden animate-in zoom-in-95 duration-200">
                        <div className="bg-slate-900 px-6 py-4 flex justify-between items-center text-white">
                            <h3 className="font-bold text-lg">{editingId ? 'Cập nhật' : 'Thêm mới'} thông tin tổ đội</h3>
                            <button onClick={() => { setIsTeamInfoFormOpen(false); setEditingId(null); }} className="text-slate-400 hover:text-white transition"><X /></button>
                        </div>
                        <form onSubmit={handleSaveTeamInfo} className="p-6 flex flex-col gap-6">
                            <div className="space-y-4">
                                <div>
                                    <label className="block text-sm font-black text-slate-900 mb-2 uppercase tracking-tight">Tên tổ đội *</label>
                                    <select 
                                        value={isCustomTeamInfoName ? 'Khác' : (allProjectTeamNames.includes(teamInfoForm.team_name) ? teamInfoForm.team_name : (teamInfoForm.team_name ? 'Khác' : ''))}
                                        onChange={(e) => {
                                            const val = e.target.value;
                                            if (val === 'Khác') {
                                                setIsCustomTeamInfoName(true);
                                                setTeamInfoForm(prev => ({ ...prev, team_name: '' }));
                                            } else {
                                                setIsCustomTeamInfoName(false);
                                                setTeamInfoForm(prev => ({ ...prev, team_name: val }));
                                            }
                                        }}
                                        className="w-full bg-slate-50 border-2 border-slate-200 rounded-xl px-4 py-3 text-sm font-bold text-slate-900 outline-none focus:border-indigo-500 focus:bg-white transition"
                                    >
                                        <option value="">-- Chọn tổ đội từ công trình --</option>
                                        {allProjectTeamNames.map(name => (
                                            <option key={name} value={name}>{name}</option>
                                        ))}
                                        <option value="Khác">Khác...</option>
                                    </select>
                                    {(isCustomTeamInfoName || (!allProjectTeamNames.includes(teamInfoForm.team_name) && teamInfoForm.team_name)) && (
                                        <input 
                                            type="text" 
                                            value={teamInfoForm.team_name || ''}
                                            onChange={(e) => setTeamInfoForm(prev => ({ ...prev, team_name: e.target.value }))}
                                            className="w-full mt-2 bg-slate-50 border-2 border-slate-200 rounded-xl px-4 py-3 text-sm font-bold text-slate-900 outline-none focus:border-indigo-500 focus:bg-white transition"
                                            placeholder="Nhập tên tổ đội..."
                                            required
                                        />
                                    )}
                                </div>
                                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                                    <div>
                                        <label className="block text-sm font-black text-slate-900 mb-2 uppercase tracking-tight">Tên tài khoản</label>
                                        <input 
                                            type="text" 
                                            value={teamInfoForm.account_name || ''}
                                            onChange={(e) => setTeamInfoForm(prev => ({ ...prev, account_name: e.target.value }))}
                                            className="w-full bg-slate-50 border-2 border-slate-200 rounded-xl px-4 py-3 text-sm font-bold text-slate-900 outline-none focus:border-indigo-500 focus:bg-white transition"
                                            placeholder="Ví dụ: NGUYEN VAN A"
                                        />
                                    </div>
                                    <div>
                                        <label className="block text-sm font-black text-slate-900 mb-2 uppercase tracking-tight">Số tài khoản</label>
                                        <input 
                                            type="text" 
                                            value={teamInfoForm.account_number || ''}
                                            onChange={(e) => setTeamInfoForm(prev => ({ ...prev, account_number: e.target.value }))}
                                            className="w-full bg-slate-50 border-2 border-slate-200 rounded-xl px-4 py-3 text-sm font-bold text-slate-900 outline-none focus:border-indigo-500 focus:bg-white transition"
                                            placeholder="Nhập số tài khoản..."
                                        />
                                    </div>
                                </div>
                                <div>
                                    <label className="block text-sm font-black text-slate-900 mb-2 uppercase tracking-tight">Ngân hàng</label>
                                    <input 
                                        type="text" 
                                        value={teamInfoForm.bank_name || ''}
                                        onChange={(e) => setTeamInfoForm(prev => ({ ...prev, bank_name: e.target.value }))}
                                        className="w-full bg-slate-50 border-2 border-slate-200 rounded-xl px-4 py-3 text-sm font-bold text-slate-900 outline-none focus:border-indigo-500 focus:bg-white transition"
                                        placeholder="Ví dụ: VIETINBANK"
                                    />
                                </div>
                            </div>
                            <div className="flex gap-3 w-full justify-end border-t border-slate-100 pt-4">
                                <button 
                                    type="button" 
                                    onClick={() => { setIsTeamInfoFormOpen(false); setEditingId(null); }}
                                    className="px-6 py-3 rounded-xl font-bold text-slate-500 hover:bg-slate-100 transition text-sm whitespace-nowrap"
                                >
                                    Hủy
                                </button>
                                <button 
                                    type="submit" 
                                    className="px-6 py-3 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl font-bold transition text-sm whitespace-nowrap"
                                >
                                    Lưu lại
                                </button>
                            </div>
                        </form>
                    </div>
                </div>
            )}

            <ConfirmModal
                isOpen={confirmDeleteTeamInfoId !== null}
                title="Xác nhận xóa"
                message="Bạn có chắc chắn muốn xóa thông tin tài khoản của tổ đội này? Hành động này không thể hoàn tác."
                onConfirm={() => handleDeleteTeamInfo(confirmDeleteTeamInfoId)}
                onCancel={() => setConfirmDeleteTeamInfoId(null)}
                type="danger"
            />
        </div>
    );
}
