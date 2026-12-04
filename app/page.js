'use client';
/* eslint-disable react-hooks/exhaustive-deps, react-hooks/set-state-in-effect */

import React, { useState, useMemo, useEffect, useRef } from 'react';
import Sidebar from '@/components/Sidebar';
import HomeDashboard from '@/components/HomeDashboard';
import Dashboard from '@/components/Dashboard';
import HistoryTable from '@/components/HistoryTable';
import InputForm from '@/components/InputForm';
import LoginForm from '@/components/LoginForm';
import ApprovalWorkflow from '@/components/ApprovalWorkflow';
import ProjectManager from '@/components/ProjectManager';
import ExpenseSummary from '@/components/ExpenseSummary';
import RevenueCostReport from '@/components/RevenueCostReport';
import PartnerDebts from '@/components/PartnerDebts';
import CustomerDebts from '@/components/CustomerDebts';
import EmployeeSalary from '@/components/EmployeeSalary';
import ExcelImportModal from '@/components/ExcelImportModal';
import MaterialOrder from '@/components/MaterialOrder';
import MaterialWarehouse from '@/components/MaterialWarehouse';
import SupplierDebt from '@/components/SupplierDebt';
import PurchaseInvoices from '@/components/PurchaseInvoices';
import MaterialOrderManager from '@/components/MaterialOrderManager';
import MaterialProcessing from '@/components/MaterialProcessing';
import MaterialCatalog from '@/components/MaterialCatalog';
import ExpectedInvoices from '@/components/ExpectedInvoices';
import ConfirmModal from '@/components/ConfirmModal';
import UserModal from '@/components/UserModal';
import ChangePasswordModal from '@/components/ChangePasswordModal';
import SystemConfigModal from '@/components/SystemConfigModal';
import UserWorkHistoryModal from '@/components/UserWorkHistoryModal';
import UserActivityTimeline from '@/components/UserActivityTimeline';
import Trash from '@/components/Trash';
import SignatureScannerModal from '@/components/SignatureScannerModal';
import DeleteApprovals from '@/components/DeleteApprovals';
import { supabase } from '@/lib/supabase';
import { formatCurrency, formatDateVN, parseVietnameseNumber, parseDateVN, toMonthKey, EXPENSE_CATEGORIES, sortPhases, comparePhases } from '@/lib/utils';
import { AlertCircle, CheckCircle2, Plus, Trash2, Key, Edit3, Search, Printer, Download, Clock, Lock, Unlock, Filter, Eye, EyeOff } from 'lucide-react';

// --- CONFIG & CONSTANTS ---
const getIncomeType = (i) => {
    if (!i) return 'INCOME_REAL';
    let metadata = null;
    if (i.note) {
        try {
            const parsed = JSON.parse(i.note);
            metadata = parsed;
            if (parsed?.type_data) return parsed.type_data;
        } catch(e) {}
    }
    if (Number(i.post_tax_amount) > 0 || Number(i.amount) > 0 || i.invoice_no) return 'INCOME_INVOICE';
    if (metadata && typeof metadata === 'object' && 'actual_received_amount' in metadata) return 'INCOME_REAL';
    return metadata?.is_offset ? 'INCOME_INVOICE' : 'INCOME_REAL';
};

// Tổng tiền đã tạm ứng của 1 công trình từ các dòng thu (incomes) của công trình đó.
// Đợt Tạm ứng có 2 bản ghi: dòng hóa đơn/HSTT (INCOME_INVOICE) và dòng thực nhận (INCOME_REAL),
// cả hai đều mang actual_received_amount -> cộng cả hai sẽ bị gấp đôi. Ưu tiên dòng thực nhận.
const calcAdvanceTotal = (projectIncomes) => {
    const advanceIncomes = (projectIncomes || []).filter(i => {
        const phaseLower = (i.phase || '').toLowerCase();
        let isAdv = phaseLower.includes('tạm ứng') || phaseLower.includes('tam ung');
        if (i.note) {
            try {
                const parsed = JSON.parse(i.note);
                if (parsed?.is_advance) isAdv = true;
            } catch(e) {}
        }
        return isAdv;
    });
    const realAdvanceIncomes = advanceIncomes.filter(i => getIncomeType(i) === 'INCOME_REAL');
    const advanceSource = realAdvanceIncomes.length > 0 ? realAdvanceIncomes : advanceIncomes;
    return advanceSource.reduce((sum, i) => {
        let val = 0;
        if (i.note) {
            try {
                const parsed = JSON.parse(i.note);
                if (parsed && typeof parsed === 'object') {
                    // HSTT = Thực tế + Cấn trừ
                    val = (Number(parsed.actual_received_amount) || 0) + (Number(parsed.deduction_amount) || 0);
                }
            } catch(e) {}
        }
        if (val === 0) {
            val = Number(i.post_tax_amount || i.amount) || 0;
        }
        return sum + val;
    }, 0);
};

const getIncomeActualAmount = (income) => {
    try {
        const metadata = JSON.parse(income?.note || '{}');
        return (Number(metadata.actual_received_amount) || 0) + (Number(metadata.deduction_amount) || 0);
    } catch (e) {
        return 0;
    }
};

const getIncomeInvoiceDate = (i) => {
    if (i?.note) {
        try {
            const parsed = JSON.parse(i.note);
            if (parsed && typeof parsed === 'object' && parsed.invoice_date) {
                return parsed.invoice_date;
            }
        } catch(e) {}
    }
    return i?.invoice_date || '';
};

const ROLES = {
    ADMIN: 'ADMIN', GIAMDOC: 'GIÁM ĐỐC', THUKY: 'THƯ KÝ',
    QS: 'QS', QSTRUONG: 'QS TRƯỞNG', GS: 'GS', KETOAN: 'KẾ TOÁN'
};

const STATUSES = {
    DRAFT: 'Draft', WAITING_QS: 'Waiting QS', WAITING_ACC: 'Waiting Accounting',
    WAITING_PRINT: 'Waiting Print',
    APPROVED: 'Approved', REJECTED: 'Rejected', PAID: 'Paid', ACCOUNTED: 'Accounted'
};

const normalizeRoleName = (value) => {
    if (value === null || value === undefined) return '';
    return value
        .toString()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toUpperCase()
        .trim();
};

const DATA_FETCH_TIMEOUT_MS = 18000;
// Nguồn dữ liệu nặng (phiếu DNTT chứa chữ ký/file đính kèm) cần thời gian tải lâu hơn
const SLOW_SOURCE_TIMEOUT_MS = 60000;
const SLOW_SOURCE_LABELS = ['đề nghị thanh toán'];

const withTimeout = (promise, label, timeoutMs = DATA_FETCH_TIMEOUT_MS) => {
    let timeoutId;
    const timeoutPromise = new Promise((_, reject) => {
        timeoutId = setTimeout(() => {
            reject(new Error(`Timeout khi tải ${label}`));
        }, timeoutMs);
    });

    return Promise.race([promise, timeoutPromise]).finally(() => {
        clearTimeout(timeoutId);
    });
};

const normalizeMaterialSyncText = (value = '') => (value || '')
    .toString()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');

const parseMaterialOrderPhase = (value = '') => {
    const normalized = (value || '')
        .toString()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/đ/g, 'd')
        .replace(/Đ/g, 'D')
        .toLowerCase();
    const match = normalized.match(/dot\s*(\d+|mua\s*ho|order\s*ho)/i);
    if (!match) return '';
    const phase = match[1].replace(/\s+/g, ' ').trim();
    return /^\d+$/.test(phase) ? `dot ${phase}` : phase;
};

const uploadMaterialInvoiceFile = async (file, projectName) => {
    if (!file?.url) return '';
    if (/^https?:\/\//i.test(file.url)) return file.url;

    const response = await fetch(file.url);
    const blob = await response.blob();
    const originalName = file.name || 'invoice';
    const dotIndex = originalName.lastIndexOf('.');
    const fileExt = dotIndex !== -1 ? originalName.slice(dotIndex + 1) : 'pdf';
    const baseName = dotIndex !== -1 ? originalName.slice(0, dotIndex) : originalName;
    const sanitizedName = baseName.replace(/[^a-zA-Z0-9.\-_]/g, '_');
    const sanitizedProject = (projectName || 'material_order').replace(/[^a-zA-Z0-9.\-_]/g, '_');
    const fileName = `dntt_invoice_${Date.now()}_${Math.random().toString(36).slice(2, 8)}_${sanitizedName}.${fileExt}`;
    const filePath = `${sanitizedProject}/invoices/${fileName}`;

    const { error: uploadError } = await supabase.storage
        .from('invoices')
        .upload(filePath, blob, {
            upsert: false,
            contentType: file.type || blob.type || 'application/octet-stream'
        });
    if (uploadError) throw uploadError;

    const { data } = supabase.storage.from('invoices').getPublicUrl(filePath);
    return data?.publicUrl || '';
};

const syncMaterialOrderInvoicesFromDntt = async (requestId, distribution = []) => {
    const invoiceRows = (distribution || []).filter(row => {
        const files = row.material_invoice_files || row.invoiceFiles || [];
        return row.invoice_no || row.invoice_date || files.length > 0;
    });
    if (!requestId || invoiceRows.length === 0) return;

    const { data: request, error: requestError } = await supabase
        .from('approval_requests')
        .select('id, doc_type, project_name, recipient, reason')
        .eq('id', requestId)
        .single();
    if (requestError || !request) throw requestError || new Error('Không tìm thấy phiếu DNTT để đồng bộ hóa đơn vật tư.');

    let parsedReason = {};
    try {
        parsedReason = JSON.parse(request.reason || '{}');
    } catch(e) {
        parsedReason = {};
    }

    const targetProject = parsedReason.project || request.project_name || invoiceRows[0]?.project_name || '';
    const targetPhase = parseMaterialOrderPhase(parsedReason.orderPhase || invoiceRows.map(row => row.note).find(Boolean) || '');
    const materialOrderId = parsedReason.material_order_id || parsedReason.materialOrderId || '';

    let materialOrders = [];
    if (materialOrderId) {
        const { data, error } = await supabase
            .from('material_orders')
            .select('id, project_name, order_phase, invoices, invoice_number, invoice_date, invoice_pdf_url')
            .eq('id', materialOrderId);
        if (error) throw error;
        materialOrders = data || [];
    } else {
        const { data, error } = await supabase
            .from('material_orders')
            .select('id, project_name, order_phase, invoices, invoice_number, invoice_date, invoice_pdf_url')
            .eq('project_name', targetProject)
            .limit(10);
        if (error) throw error;
        const targetProjectKey = normalizeMaterialSyncText(targetProject);
        materialOrders = (data || []).filter(order => {
            const orderProjectKey = normalizeMaterialSyncText(order.project_name);
            if (!orderProjectKey || !targetProjectKey) return false;
            if (!orderProjectKey.includes(targetProjectKey) && !targetProjectKey.includes(orderProjectKey)) return false;
            if (!targetPhase) return true;
            return parseMaterialOrderPhase(order.order_phase || '') === targetPhase;
        });
    }

    const matchedOrder = materialOrders[0];
    if (!matchedOrder) return;

    const generatedInvoices = [];
    for (const row of invoiceRows) {
        const files = row.material_invoice_files || row.invoiceFiles || [];
        if (files.length === 0) {
            generatedInvoices.push({
                number: row.invoice_no || '',
                date: row.invoice_date || '',
                pdf_url: ''
            });
            continue;
        }

        for (const file of files) {
            const publicUrl = await uploadMaterialInvoiceFile(file, matchedOrder.project_name || targetProject);
            generatedInvoices.push({
                number: row.invoice_no || '',
                date: row.invoice_date || '',
                pdf_url: publicUrl,
                file_name: file.name || ''
            });
        }
    }

    const existingInvoices = Array.isArray(matchedOrder.invoices) ? matchedOrder.invoices : [];
    const seenKeys = new Set();
    const mergedInvoices = [...generatedInvoices, ...existingInvoices].filter(inv => {
        const key = [inv.number || '', inv.date || '', inv.pdf_url || '', inv.file_name || ''].join('|');
        if (seenKeys.has(key)) return false;
        seenKeys.add(key);
        return inv.number?.trim() || inv.date || inv.pdf_url;
    });
    const firstInvoice = mergedInvoices[0] || { number: '', date: '', pdf_url: '' };

    const { error: updateError } = await supabase
        .from('material_orders')
        .update({
            invoices: mergedInvoices,
            invoice_number: firstInvoice.number || null,
            invoice_date: firstInvoice.date || null,
            invoice_pdf_url: firstInvoice.pdf_url || null
        })
        .eq('id', matchedOrder.id);
    if (updateError) throw updateError;
};

const isTabAllowed = (tabId, user, systemConfig) => {
    if (!user) return false;
    const role = user.role?.toUpperCase() || '';
    const normRole = normalizeRoleName(user.role);
    const isThuKy = role === 'THƯ KÝ';
    const isKeToanThue = role === 'KẾ TOÁN THUẾ';
    const canManageUsers = ['ADMIN', 'GIÁM ĐỐC', 'PHÓ GIÁM ĐỐC', 'PHÓ GĐ'].includes(role);
    const canManageSystem = canManageUsers || ['KẾ TOÁN', 'KẾ TOÁN THUẾ', 'KẾ TOÁN TỔNG HỢP', 'KẾ TOÁN VẬT TƯ', 'KẾ TOÁN CHI PHÍ', 'QS', 'QS TRƯỞNG'].includes(role);
    const canViewApprovals = canManageSystem || role === 'THƯ KÝ';
    const canInputData = canManageSystem || role === 'THƯ KÝ';
    const canViewDashboard = ['ADMIN', 'GIÁM ĐỐC', 'PHÓ GIÁM ĐỐC', 'PHÓ GĐ', 'KẾ TOÁN', 'KẾ TOÁN THUẾ', 'KẾ TOÁN TỔNG HỢP', 'KẾ TOÁN VẬT TƯ', 'KẾ TOÁN CHI PHÍ', 'QS', 'QS TRƯỞNG', 'THƯ KÝ'].includes(role);
    const canViewReports = user.canViewFinance !== false;
    const canCreateDNTT = true;

    switch (tabId) {
        case 'home':
            return normRole === 'QS TRUONG' || normRole === 'ADMIN';
        case 'dashboard':
            return canViewDashboard && !isKeToanThue;
        case 'expense-summary':
        case 'revenue-cost':
            return canViewReports && !isKeToanThue && !['GS', 'GIÁM SÁT'].includes(role);
        case 'history':
            return canViewReports && !['GS', 'GIÁM SÁT'].includes(role);
        case 'input':
            return canInputData && !isThuKy && !isKeToanThue;
        case 'partner-debts':
            return (canInputData || isThuKy) && !isKeToanThue;
        case 'materials':
            return !isThuKy && !isKeToanThue;
        case 'dntt-approvals':
            return (canCreateDNTT || canViewApprovals) && !isKeToanThue;
        case 'expected-invoices':
            return !['CHỈ HUY TRƯỞNG', 'CHT', 'GIÁM SÁT', 'GS'].includes(role);
        case 'customer-debts':
            return canInputData || isThuKy || isKeToanThue;
        case 'delete-approvals':
            return role === 'ADMIN';
        case 'employee-salary': {
            const isAdminUser = role === 'ADMIN' || normRole === 'ADMIN' || user.username?.toLowerCase() === 'admin';
            const isCostAccountant = role === 'KẾ TOÁN CHI PHÍ' || normRole === 'KE TOAN CHI PHI';
            return isAdminUser || isCostAccountant;
        }
        default:
            return true;
    }
};

const mojibakePattern = /(?:[ÃÄÅÆ][\u0080-\u00bf]|á[º»][\s\S]|)/;
const mojibakeArtifacts = /(?:[ÃÄÅÆ][\u0080-\u00bf]|á[º»][\s\S]||[¤¥§©ª«¬®¯°±²³´µ¶·¸¹º»¼½¾¿])/g;

const windows1252Bytes = {
    0x20ac: 0x80, 0x201a: 0x82, 0x0192: 0x83, 0x201e: 0x84,
    0x2026: 0x85, 0x2020: 0x86, 0x2021: 0x87, 0x02c6: 0x88,
    0x2030: 0x89, 0x0160: 0x8a, 0x2039: 0x8b, 0x0152: 0x8c,
    0x017d: 0x8e, 0x2018: 0x91, 0x2019: 0x92, 0x201c: 0x93,
    0x201d: 0x94, 0x2022: 0x95, 0x2013: 0x96, 0x2014: 0x97,
    0x02dc: 0x98, 0x2122: 0x99, 0x0161: 0x9a, 0x203a: 0x9b,
    0x0153: 0x9c, 0x017e: 0x9e, 0x0178: 0x9f
};

const scoreMojibake = (value = '') => (value.match(mojibakeArtifacts) || []).length;

const repairMojibakeText = (value) => {
    if (!value || !mojibakePattern.test(value) || typeof TextDecoder === 'undefined') return value;
    try {
        const bytes = Uint8Array.from(value, char => {
            const code = char.charCodeAt(0);
            return code <= 0xff ? code : (windows1252Bytes[code] ?? code & 0xff);
        });
        const decoded = new TextDecoder('utf-8').decode(bytes);
        return scoreMojibake(decoded) < scoreMojibake(value) ? decoded : value;
    } catch {
        return value;
    }
};

const repairMojibakeInElement = (root) => {
    if (!root || typeof document === 'undefined') return;
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    const textNodes = [];
    while (walker.nextNode()) textNodes.push(walker.currentNode);
    textNodes.forEach(node => {
        const repaired = repairMojibakeText(node.nodeValue);
        if (repaired !== node.nodeValue) node.nodeValue = repaired;
    });

    const attrs = ['placeholder', 'title', 'aria-label', 'alt'];
    root.querySelectorAll?.('*').forEach(el => {
        attrs.forEach(attr => {
            const current = el.getAttribute?.(attr);
            if (!current) return;
            const repaired = repairMojibakeText(current);
            if (repaired !== current) el.setAttribute(attr, repaired);
        });
    });
};

const MOCK_USERS = [
    { id: 'u1', username: 'admin', password: '0000', role: ROLES.ADMIN, name: 'Quản trị hệ thống', isLocked: false },
    { id: 'u2', username: 'giamdoc', password: '1', role: ROLES.GIAMDOC, name: 'Giám Đốc', isLocked: false },
    { id: 'u3', username: 'qs_01', password: '1', role: ROLES.QS, name: 'Nguyễn Văn QS', isLocked: false },
    { id: 'u6', username: 'ketoan_01', password: '1', role: ROLES.KETOAN, name: 'Kế toán trưởng', isLocked: false },
];

export default function Home() {
    const [usersList, setUsersList] = useState(MOCK_USERS);
    const [isUsersLoaded, setIsUsersLoaded] = useState(false);
    const [userSearchTerm, setUserSearchTerm] = useState('');
    const [systemConfig, setSystemConfig] = useState({
        input_data: false,
        edit_transaction: false,
        create_dntt: false,
        approve_dntt: false
    });
    const [isSystemConfigModalOpen, setIsSystemConfigModalOpen] = useState(false);

    const fetchUsers = async () => {
        let result = null;
        try {
            const { data, error } = await supabase.from('users').select('*').order('created_at', { ascending: true });
            if (error) throw error;
            if (data && data.length > 0) {
                const configUser = data.find(u => u.username === '__system_config__');
                if (configUser && configUser.phone) {
                    try {
                        setSystemConfig(JSON.parse(configUser.phone));
                    } catch(e) {}
                }
                const mappedUsers = data.filter(u => u.username !== '__system_config__').map(u => ({
                    ...u,
                    isLocked: u.is_locked,
                    canViewFinance: u.can_view_finance
                }));
                setUsersList(mappedUsers);
                result = mappedUsers;
            }
        } catch (err) {
            console.error('Error fetching users from Supabase, falling back to localStorage:', err);
            const savedUsers = localStorage.getItem('usersList');
            if (savedUsers) {
                try { setUsersList(JSON.parse(savedUsers)); } catch(e) {}
            }
        } finally {
            setIsUsersLoaded(true);
        }
        return result;
    };

    useEffect(() => {
        fetchUsers();
    }, []);

    // Save to local storage as fallback/backup whenever usersList changes
    useEffect(() => {
        if (isUsersLoaded) {
            // Strip heavy base64 signature_url before caching to localStorage to avoid QuotaExceededError
            const lightweightUsers = usersList.map(({ signature_url, ...rest }) => rest);
            const serialized = JSON.stringify(lightweightUsers);
            try {
                localStorage.setItem('usersList', serialized);
            } catch (err) {
                console.warn('LocalStorage quota exceeded when saving usersList, cleaning up old cache:', err);
                try {
                    // Remove bulky backup/cache keys that are already synced with Supabase
                    const bulkyCacheKeys = [
                        'expected_invoices_v1_backup',
                        'expected_invoices_v1_quarantine',
                        'misa_material_orders',
                        'misa_salary_history',
                        'system_trash_bin'
                    ];
                    bulkyCacheKeys.forEach(key => localStorage.removeItem(key));
                    localStorage.setItem('usersList', serialized);
                } catch (retryErr) {
                    console.warn('Could not cache usersList to localStorage:', retryErr);
                }
            }
        }
    }, [usersList, isUsersLoaded]);

    const [currentUser, setCurrentUser] = useState(null);
    const [isClient, setIsClient] = useState(false);

    useEffect(() => {
        setIsClient(true);
    }, []);

    useEffect(() => {
        if (!isClient || typeof document === 'undefined') return;
        
        // NOTE: Global MutationObserver for mojibake repair was removed here 
        // because it causes MS Edge to crash (Out of Memory / Timeout) during 
        // large React mounts like logging in and rendering the Dashboard.
        // Mojibake should be handled at the data parsing level if needed.
    }, [isClient]);



    const moveToTrash = async (tableName, matchColumn, matchValue, isIlike = false) => {
        try {
            const query = supabase.from(tableName).select('*');
            const { data } = isIlike ? await query.ilike(matchColumn, matchValue) : await query.eq(matchColumn, matchValue);
            if (data && data.length > 0) {
                const trashRecords = data.map(record => ({
                    original_table: tableName,
                    record_data: JSON.stringify(record),
                    deleted_by: currentUser?.username || 'unknown',
                    deleted_at: new Date().toISOString()
                }));
                try {
                    const { error } = await supabase.from('trash_bin').insert(trashRecords);
                    if (error) throw error;
                } catch (e) {
                    try {
                        const saved = localStorage.getItem('system_trash_bin');
                        let parsed = saved ? JSON.parse(saved) : [];
                        trashRecords.forEach((tr, idx) => parsed.unshift({ ...tr, id: `local_${Date.now()}_${idx}` }));
                        localStorage.setItem('system_trash_bin', JSON.stringify(parsed));
                    } catch (storageErr) {
                        console.warn('Could not save trash to localStorage:', storageErr);
                    }
                }
            }
        } catch (error) {
            console.error('Lỗi khi chuyển vào thùng rác:', error);
        }
    };

    // Heartbeat logic to track online status
    useEffect(() => {
        if (!currentUser) return;
        const updateOnlineStatus = async () => {
            if (typeof document !== 'undefined' && document.hidden) return; // Không ping Supabase nếu tab đang ẩn để tiết kiệm quota gói free
            try {
                await supabase.from('users').update({ last_online: new Date().toISOString() }).eq('id', currentUser.id);
            } catch (err) {}
        };
        updateOnlineStatus(); // trigger immediately
        const interval = setInterval(updateOnlineStatus, 60000); // every 1 min
        return () => clearInterval(interval);
    }, [currentUser]);

    const [activeTab, setActiveTab] = useState('home');

    useEffect(() => {
        if (!currentUser) return;
        if (!isTabAllowed(activeTab, currentUser, systemConfig)) {
            const defaultTabs = ['home', 'dashboard', 'customer-debts', 'materials', 'dntt-approvals'];
            for (const fallback of defaultTabs) {
                if (isTabAllowed(fallback, currentUser, systemConfig)) {
                    setActiveTab(fallback);
                    break;
                }
            }
        }
    }, [currentUser, activeTab, systemConfig]);
    const [projects, setProjects] = useState([]);
    const [projectDetails, setProjectDetails] = useState({});
    const [transactions, setTransactions] = useState([]);
    const [incomes, setIncomes] = useState([]);
    const [dnttList, setDnttList] = useState([]);
    const [highlightedReqId, setHighlightedReqId] = useState(null);
    const [dnttPrintId, setDnttPrintId] = useState(null);

    // Cột PDF ở Lịch sử chi tiền: mở phiếu DNTT ngay tại trang đang xem, không chuyển trang
    const handleOpenDnttFromHistory = (dnttId) => {
        if (dnttId) setDnttPrintId(dnttId);
    };

    const handleNavigateToHistoryWithId = (reqId, projectName, originalTable) => {
        setHighlightedReqId(reqId);
        let actualProjectName = projectName;

        if (originalTable === 'transactions') {
            const tx = transactions.find(t => t.id === reqId);
            if (tx && tx.project_name) actualProjectName = tx.project_name;
        } else if (originalTable === 'approval_requests') {
            const dntt = dnttList.find(d => d.id === reqId);
            if (dntt && dntt.project_name) actualProjectName = dntt.project_name;
        } else if (originalTable === 'incomes') {
            const inc = incomes.find(i => i.id === reqId);
            if (inc && inc.project_name) actualProjectName = inc.project_name;
        } else if (originalTable === 'partner_debts') {
            const debt = partnerDebts.find(d => d.id === reqId);
            if (debt && debt.project_name) actualProjectName = debt.project_name;
        }

        if (actualProjectName && actualProjectName !== 'Chưa rõ' && actualProjectName !== 'không rõ') {
            setSelectedProject(actualProjectName);
            setActiveTab('project-detail');
        } else {
            setActiveTab('history');
        }
    };
    const [partnerDebts, setPartnerDebts] = useState([]);
    const [expectedInvoices, setExpectedInvoices] = useState([]);
    const [selectedProject, setSelectedProject] = useState('');
    const [previousTab, setPreviousTab] = useState(null);
    const [materialSubTab, setMaterialSubTab] = useState('order');
    const [materialActionOrder, setMaterialActionOrder] = useState(null);
    const [historySearchTerm, setHistorySearchTerm] = useState('');

    
    const [isLoading, setIsLoading] = useState(true);
    const [toast, setToast] = useState({ show: false, msg: '', type: 'success' });
    const [confirmModal, setConfirmModal] = useState({ isOpen: false, message: '', onConfirm: null });
    const [userModal, setUserModal] = useState({ isOpen: false, user: null });
    const [passwordModal, setPasswordModal] = useState({ isOpen: false, user: null });
    const [historyModal, setHistoryModal] = useState({ isOpen: false, user: null });
    const [userManagementSubTab, setUserManagementSubTab] = useState('list');
    const [isSignatureScannerOpen, setIsSignatureScannerOpen] = useState(false);
    const [activityLogs, setActivityLogs] = useState([]);
    const [notifications, setNotifications] = useState([]);
    const [notificationsAvailable, setNotificationsAvailable] = useState(false);
    const [realtimeVersion, setRealtimeVersion] = useState(0);
    const [deleteRequests, setDeleteRequests] = useState([]);
    const [lastToastNotificationId, setLastToastNotificationId] = useState(null);
    const [highlightId, setHighlightId] = useState(null);
    const loadedDataSourcesRef = useRef(new Set());
    
    const showToast = (msg, type = 'success') => {
        setToast({ show: true, msg, type });
        setTimeout(() => setToast({ show: false, msg: '', type: 'success' }), 3000);
    };

    useEffect(() => {
        if (typeof window !== 'undefined') {
            window.showToast = showToast;
            window.isIntern = currentUser ? normalizeRoleName(currentUser.role) === 'THUC TAP SINH' : false;
        }
    }, [showToast, currentUser]);

    const handleSaveSignature = async (base64Signature) => {
        if (!currentUser) return;
        try {
            const { error } = await supabase.from('users').update({ signature_url: base64Signature }).eq('id', currentUser.id);
            if (error) throw error;
            setCurrentUser(prev => ({ ...prev, signature_url: base64Signature }));
            showToast(base64Signature ? 'Đã lưu chữ ký thành công!' : 'Đã xóa chữ ký!');
            logActivity(base64Signature ? 'Cập nhật' : 'Xóa', 'Hệ thống', base64Signature ? 'Cập nhật chữ ký cá nhân' : 'Xóa chữ ký cá nhân');
        } catch (error) {
            console.error('Error saving signature:', error);
            showToast('Lỗi khi lưu chữ ký!', 'error');
        }
    };

    const handleRestoreNavigation = (info) => {
        if (!info) return;
        
        let targetTab = null;
        let targetProject = info.project_name;
        
        switch (info.table) {
            case 'approval_requests':
                targetTab = 'dntt-approvals';
                break;
            case 'material_orders':
                targetTab = 'materials';
                break;
            case 'incomes':
            case 'transactions':
                targetTab = 'history'; 
                break;
            case 'partner_debts':
                targetTab = 'partner-debts';
                break;
            case 'customer_debts':
                targetTab = 'customer-debts';
                break;
            case 'expected_invoices':
                targetTab = 'expected-invoices';
                break;
            case 'users':
                targetTab = 'users';
                break;
            case 'projects':
                targetTab = 'project-detail';
                targetProject = info.project_name;
                break;
            default:
                targetTab = null;
        }

        if (targetProject && projects.some(p => p.name === targetProject)) {
            setSelectedProject(targetProject);
        }
        
        if (targetTab) {
            setActiveTab(targetTab);
            setHighlightId(info.id);
        }
    };

    const handleMarkNotificationsRead = async (ids = []) => {
        if (!ids.length) return;

        setNotifications(prev => prev.map(item => (
            ids.includes(item.id) ? { ...item, is_read: true } : item
        )));

        try {
            const { error } = await supabase
                .from('notifications')
                .update({ is_read: true })
                .in('id', ids);
            if (error) throw error;
        } catch (error) {
            console.warn('Could not mark notifications as read:', error);
        }
    };

    const handleClearNotifications = async () => {
        const visibleIds = notifications.map(item => item.id).filter(Boolean);
        if (visibleIds.length === 0) return;

        setNotifications([]);

        try {
            const toUpdateAsRecipient = [];
            const toUpdateAsSender = [];
            const toDeleteCompletely = [];

            notifications.forEach(n => {
                const currentRoleName = normalizeRoleName(currentUser?.role);
                const isRecipient = n.recipient_username === currentUser?.username || 
                                    normalizeRoleName(n.recipient_role) === currentRoleName ||
                                    normalizeRoleName(n.recipient_role) === 'ALL';
                const isSender = n.created_by === currentUser?.username;

                if (isRecipient && isSender) {
                    toDeleteCompletely.push(n.id);
                } else if (isRecipient) {
                    toUpdateAsRecipient.push(n.id);
                } else if (isSender) {
                    toUpdateAsSender.push(n.id);
                }
            });

            if (toDeleteCompletely.length > 0) {
                const { error } = await supabase.from('notifications').delete().in('id', toDeleteCompletely);
                if (error) throw error;
            }
            if (toUpdateAsRecipient.length > 0) {
                const { error } = await supabase.from('notifications').update({ recipient_deleted: true }).in('id', toUpdateAsRecipient);
                if (error) throw error;
            }
            if (toUpdateAsSender.length > 0) {
                const { error } = await supabase.from('notifications').update({ sender_deleted: true }).in('id', toUpdateAsSender);
                if (error) throw error;
            }
        } catch (error) {
            console.warn('Could not clear notifications:', error);
            await fetchData(false);
        }
    };

    const handleNotificationOpen = async (notification) => {
        if (!notification) return;
        if (notification.id && !notification.is_read) {
            const currentRoleName = normalizeRoleName(currentUser?.role);
            const isRecipient = notification.recipient_username === currentUser?.username || 
                                normalizeRoleName(notification.recipient_role) === currentRoleName ||
                                normalizeRoleName(notification.recipient_role) === 'ALL';
            if (isRecipient) {
                await handleMarkNotificationsRead([notification.id]);
            }
        }

        if (notification.project_name && projects.some(p => p.name === notification.project_name)) {
            setSelectedProject(notification.project_name);
        }

        if (notification.type === 'delete_request') {
            setActiveTab('delete-approvals');
            return;
        }

        if (notification.source_table === 'approval_requests') {
            setActiveTab('dntt-approvals');
            return;
        }

        if (notification.source_table === 'transactions') {
            setActiveTab('project-detail');
            if (notification.source_id) setHighlightId(notification.source_id);
        }
    };

    useEffect(() => {
        if (highlightId && !isLoading) {
            const timer = setTimeout(() => {
                const el = document.getElementById(`row-${highlightId}`);
                if (el) {
                    el.scrollIntoView({ behavior: 'smooth', block: 'center' });
                    el.classList.add('!bg-amber-200', 'animate-pulse', 'transition-colors', 'duration-1000');
                    setTimeout(() => {
                        el.classList.remove('!bg-amber-200', 'animate-pulse');
                    }, 5000);
                }
            }, 300);
            return () => clearTimeout(timer);
        }
    }, [highlightId, isLoading, activeTab]);

    const handleLogin = async (user) => {
        let configChanged = false;
        const newConfig = { ...systemConfig };

        if (user.login_ip) {
            const history = newConfig.ip_history?.[user.username] || [];
            // Only add if it's not the last IP recorded to avoid spamming the same IP
            if (history[history.length - 1] !== user.login_ip) {
                newConfig.ip_history = {
                    ...(newConfig.ip_history || {}),
                    [user.username]: [...history, user.login_ip].slice(-10) // Keep last 10 IPs
                };
                configChanged = true;
            }
            delete user.login_ip;
        }

        if (configChanged) {
            await handleSaveSystemConfig(newConfig);
        }
        setCurrentUser(user);
        
        const defaultTabs = ['home', 'dashboard', 'customer-debts', 'materials', 'dntt-approvals'];
        let startingTab = 'materials';
        for (const fallback of defaultTabs) {
            if (isTabAllowed(fallback, user, newConfig)) {
                startingTab = fallback;
                break;
            }
        }
        setActiveTab(startingTab);
    };

    const logActivity = async (actionType, module, description, projectName = null) => {
        if (!currentUser) return;
        try {
            const { error } = await supabase.from('activity_logs').insert([{
                username: currentUser.username,
                action_type: actionType,
                module: module,
                description: description,
                project_name: projectName
            }]);
            if (error) {
                console.error('Supabase insert error for activity_logs:', error);
                // Optionally show a toast for debugging:
                // showToast('Lỗi ghi log: ' + error.message, 'error');
            }
        } catch (e) {
            console.error('Failed to log activity', e);
        }
    };

    const isFieldDnttCreatorRole = (roleName) => {
        const normalizedRole = normalizeRoleName(roleName);
        return normalizedRole === 'GS' || normalizedRole === 'CHT' || normalizedRole === 'CHI HUY TRUONG';
    };

    const getNotificationRecipients = (roleMatcher, fallbackRole) => {
        const matchedUsers = usersList.filter(user => {
            if (!user?.username || user.username === '__system_config__') return false;
            return roleMatcher(normalizeRoleName(user.role));
        });

        if (matchedUsers.length > 0) {
            return matchedUsers.map(user => ({
                username: user.username,
                role: user.role
            }));
        }

        return fallbackRole ? [{ recipient_role: fallbackRole }] : [];
    };

    const getCostAccountingRecipients = () =>
        getNotificationRecipients(roleName => roleName.includes('KE TOAN') && !roleName.includes('THUE'), 'KẾ TOÁN');

    const getAdminRecipients = () =>
        getNotificationRecipients(roleName => roleName === 'ADMIN', 'ADMIN');

    const getDeleteApprovalRecipients = () =>
        getNotificationRecipients(roleName => roleName === 'ADMIN' || roleName === 'QS TRUONG', 'ADMIN');

    const getDeleteRequestRequester = (request) => {
        if (!request) return null;
        const lookupValue = (request.requested_by || '').trim();
        if (!lookupValue) return null;
        const directMatch = usersList.find(user => user.username === lookupValue);
        if (directMatch) return directMatch;
        return usersList.find(user =>
            (user.name || '').trim() === lookupValue ||
            (user.username || '').trim() === lookupValue
        ) || null;
    };

    const syncDeleteRequestNotifications = async (deleteRequestRows = []) => {
        const pendingRequests = (deleteRequestRows || []).filter(req => req?.status === 'pending');
        if (pendingRequests.length === 0) return;

        for (const request of pendingRequests) {
            const requester = getDeleteRequestRequester(request);
            const requestLabel = request.record_name || request.original_table || 'dữ liệu';

            await createNotifications({
                recipients: getDeleteApprovalRecipients(),
                title: 'Đề nghị xóa dữ liệu',
                message: `${requester?.name || request.requested_by || 'Một người dùng'} vừa gửi đề nghị xóa: ${requestLabel}.`,
                type: 'delete_request',
                sourceTable: 'delete_requests',
                sourceId: request.id || `${request.original_table}:${request.record_id}`,
                projectName: request.project_name || null
            });
        }
    };

    const cleanupStaleDeleteRequestNotifications = async (deleteRequestRows = []) => {
        try {
            const pendingRequests = (deleteRequestRows || []).filter(req => req?.status === 'pending');
            const pendingRequestIds = new Set(pendingRequests.map(req => String(req.id)).filter(Boolean));
            const pendingRecordKeys = new Set(
                pendingRequests
                    .map(req => `${req.original_table || ''}|${req.record_id || ''}`)
                    .filter(key => key !== '|')
            );

            const { data: deleteNotifications, error } = await supabase
                .from('notifications')
                .select('id, source_table, source_id, type')
                .eq('type', 'delete_request');

            if (error) {
                console.warn('Could not load delete request notifications for cleanup:', error);
                return;
            }

            const staleIds = (deleteNotifications || [])
                .filter(notification => {
                    if (notification.source_table === 'delete_requests') {
                        return !pendingRequestIds.has(String(notification.source_id || ''));
                    }
                    const recordKey = `${notification.source_table || ''}|${notification.source_id || ''}`;
                    return !pendingRecordKeys.has(recordKey);
                })
                .map(notification => notification.id)
                .filter(Boolean);

            if (staleIds.length === 0) return;

            const { error: cleanupError } = await supabase
                .from('notifications')
                .update({ is_read: true, recipient_deleted: true })
                .in('id', staleIds);

            if (cleanupError) {
                console.warn('Could not cleanup stale delete request notifications:', cleanupError);
                return;
            }

            setNotifications(prev => prev.filter(notification => !staleIds.includes(notification.id)));
        } catch (error) {
            console.warn('Failed to cleanup stale delete request notifications:', error);
        }
    };

    const notifyDeleteRequestRequester = async (request, status, originalLabel) => {
        const requester = getDeleteRequestRequester(request);
        if (!requester?.username) return false;
        return createNotifications({
            recipients: [{ username: requester.username, role: requester.role }],
            title: status === 'approved' ? 'Yêu cầu xóa đã được duyệt' : 'Yêu cầu xóa đã bị từ chối',
            message: status === 'approved'
                ? `Yêu cầu xóa ${originalLabel || 'dữ liệu'} của bạn đã được phê duyệt.`
                : `Yêu cầu xóa ${originalLabel || 'dữ liệu'} của bạn đã bị từ chối.`,
            type: status === 'approved' ? 'delete_request_approved' : 'delete_request_rejected',
            sourceTable: 'delete_requests',
            sourceId: request.id || `${request.original_table}:${request.record_id}:${status}`,
            projectName: request.project_name || null
        });
    };

    const createNotifications = async ({
        recipients = [],
        title,
        message,
        type = 'info',
        sourceTable = null,
        sourceId = null,
        projectName = null
    }) => {
        const uniqueRecipients = Array.from(new Map(recipients.map(recipient => {
            const key = recipient.username || recipient.recipient_username || `role:${recipient.role || recipient.recipient_role || 'ALL'}`;
            return [key, recipient];
        })).values());

        if (uniqueRecipients.length === 0) return false;

        const rows = uniqueRecipients.map(recipient => ({
            recipient_username: recipient.username || recipient.recipient_username || null,
            recipient_role: recipient.role || recipient.recipient_role || null,
            title,
            message,
            type,
            source_table: sourceTable,
            source_id: sourceId ? String(sourceId) : null,
            project_name: projectName,
            created_by: currentUser?.username || null,
            is_read: false
        }));

        try {
            const { data: existingNotifications, error: existingError } = await supabase
                .from('notifications')
                .select('id, recipient_username, recipient_role, source_table, source_id, type');

            if (existingError) {
                console.warn('Could not check duplicate notifications:', existingError);
            }

            const existingKeys = new Set((existingNotifications || []).map(item => (
                [
                    item.source_table || '',
                    item.source_id || '',
                    item.type || '',
                    item.recipient_username || '',
                    item.recipient_role || ''
                ].join('|')
            )));

            const filteredRows = rows.filter(row => !existingKeys.has([
                row.source_table || '',
                row.source_id || '',
                row.type || '',
                row.recipient_username || '',
                row.recipient_role || ''
            ].join('|')));

            if (filteredRows.length === 0) {
                return false;
            }
            const { error } = await supabase.from('notifications').insert(filteredRows);
            if (error) {
                console.warn('Notifications table might not exist yet:', error);
                return false;
            }
            return true;
        } catch (error) {
            console.warn('Failed to create notifications:', error);
            return false;
        }
    };

    const fetchProjectsData = async () => {
        const baseSelect = 'id, name, contract_value_after_tax, advance_value, debt_to_collect, plhds, status, contract_no, address, cht_name, cht_phone, project_type, general_contractor, investor';
        let projData = null;
        let error = null;

        ({ data: projData, error } = await supabase
            .from('projects')
            .select(`${baseSelect}, settlement_value, gtbl_value`)
            .order('name'));

        if (error) {
            ({ data: projData, error } = await supabase
                .from('projects')
                .select(baseSelect)
                .order('name'));
        }
        if (error) throw error;
        const sortedProjData = (projData || []).sort((a, b) => {
            const isCompletedA = a.status === 'Finish';
            const isCompletedB = b.status === 'Finish';
            if (isCompletedA && !isCompletedB) return 1;
            if (!isCompletedA && isCompletedB) return -1;
            return (a.name || '').localeCompare(b.name || '');
        });
        setProjects(sortedProjData);
        if (sortedProjData.length > 0) {
            setSelectedProject(prev => prev ? prev : sortedProjData[0].name);
        }

        const details = {};
        projData?.forEach(p => {
            const plhdArray = p.plhds || [];
            const extraPlhdTotal = plhdArray.reduce((sum, val) => sum + (parseFloat(val) || 0), 0);
            const debtToCollect = p.debt_to_collect || 0;

            let subContractsTotal = 0;
            let subContractsAdvance = 0;
            let subContractsAnnexesTotal = 0;
            try {
                if (p.contract_no && p.contract_no.startsWith('{')) {
                    const parsed = JSON.parse(p.contract_no);
                    if (parsed.sub_contracts) {
                        parsed.sub_contracts.forEach(sc => {
                            subContractsTotal += (Number(sc.value) || 0);
                            const scAnnexSum = (sc.annexes || []).reduce((sum, ax) => sum + (Number(ax.value) || 0), 0);
                            subContractsTotal += scAnnexSum;
                            subContractsAnnexesTotal += scAnnexSum;
                            subContractsAdvance += (Number(sc.advance) || 0);
                        });
                    }
                }
            } catch(e) {}
            
            // Giá trị tạm ứng dự phòng (từ hồ sơ công trình); số thực tế được tính lại theo incomes
            // bằng useEffect ở dưới vì incomes có thể chưa tải xong tại thời điểm này.
            const baseAdvance = (p.advance_value || 0) + subContractsAdvance;

            details[p.name] = {
                contractValueAfterTax: p.contract_value_after_tax,
                baseAdvance: baseAdvance,
                advanceValue: baseAdvance,
                debtToCollect: debtToCollect,
                extraPlhdTotal: extraPlhdTotal,
                subContractsAnnexesTotal: subContractsAnnexesTotal,
                totalContractAndPlhd: (p.contract_value_after_tax || 0) + debtToCollect + extraPlhdTotal + subContractsTotal,
                contractNo: p.contract_no,
                address: p.address || '',
                chtName: p.cht_name || '',
                chtPhone: p.cht_phone || '',
                projectType: p.project_type || 'TRỰC TIẾP ORDER',
                plhds: plhdArray,
                status: p.status || 'Doing',
                generalContractor: p.general_contractor || '',
                investor: p.investor || '',
                settlementValue: p.settlement_value || 0,
                gtblValue: p.gtbl_value || 0
            };
        });
        setProjectDetails(details);
    };

    const fetchAllRows = async (createQuery, pageSize = 1000) => {
        const rows = [];
        let page = 0;
        while (true) {
            let result = await createQuery().range(page * pageSize, (page + 1) * pageSize - 1);
            // Thử lại 1 lần nếu trang tải lỗi (mạng chậm / timeout phía server)
            if (result.error) {
                await new Promise(r => setTimeout(r, 800));
                result = await createQuery().range(page * pageSize, (page + 1) * pageSize - 1);
            }
            const { data, error } = result;
            if (error) throw error;
            rows.push(...(data || []));
            if (!data || data.length < pageSize) return rows;
            page++;
        }
    };

    const fetchTransactionsData = async () => {
        const allTrans = await fetchAllRows(() => supabase
            .from('transactions')
            .select('id, project_name, accounting_date, document_date, code, debit, credit, invoice_no, invoice_date, recipient, corresponding_account, supplier_customer, note, expense_category, cost_type, created_at, created_by')
            .order('accounting_date', { ascending: false })
            .order('id', { ascending: true })
        );

        const normalizedTransData = (allTrans || []).map(t => ({
            ...t,
            code: t.code ? t.code.toString().trim().replace(',', '.') : t.code
        }));
        setTransactions(normalizedTransData);
    };
    const fetchIncomesData = async () => {
        const incData = await fetchAllRows(() => supabase
            .from('incomes')
            .select('id, project_name, date, phase, amount, vat_amount, post_tax_amount, is_paid, content, note, created_at, created_by')
            .order('date', { ascending: false })
        );
        setIncomes(incData || []);
    };

    const fetchApprovalRequestsData = async () => {
        const approvalData = await fetchAllRows(() => supabase
            .from('approval_requests')
            .select('id, code, title, amount, doc_type, project_name, recipient, requester, total_amount, reason, status, category, priority, notes, cashier_approved, created_by, created_at')
            .order('created_at', { ascending: false }),
            250
        );
        setDnttList(approvalData || []);
    };

    const fetchPartnerDebtsData = async () => {
        try {
            const debtsData = await fetchAllRows(() => supabase
                .from('partner_debts')
                .select('id, partner_name, project_name, debt_type, debt_amount, paid_amount, amount, note, notes, status, created_by, created_at')
                .order('created_at', { ascending: false })
            );
            setPartnerDebts(debtsData || []);
        } catch (e) {
            console.warn('Partner debts table might not exist yet', e);
        }
    };

    const fetchExpectedInvoicesData = async () => {
        try {
            const expInvData = await fetchAllRows(() => supabase
                .from('expected_invoices')
                .select('id, project_name, supplier_customer, expected_date, amount, note, status, created_at')
            );
            setExpectedInvoices(expInvData || []);
        } catch (e) {
            console.warn('Expected invoices table might not exist yet', e);
        }
    };

    const fetchNotificationsData = async () => {
        try {
            const notificationFilters = [
                currentUser?.username ? `recipient_username.eq.${currentUser.username}` : null,
                currentUser?.role ? `recipient_role.eq.${currentUser.role}` : null,
                'recipient_role.eq.ALL',
                currentUser?.username ? `created_by.eq.${currentUser.username}` : null
            ].filter(Boolean).join(',');

            const notificationFields = 'id, recipient_username, recipient_role, title, message, type, source_table, source_id, created_by, is_read, recipient_deleted, sender_deleted, created_at';
            let notificationData;
            try {
                notificationData = await fetchAllRows(() => {
                    let query = supabase
                        .from('notifications')
                        .select(notificationFields)
                        .order('created_at', { ascending: false });
                    return notificationFilters ? query.or(notificationFilters) : query;
                });
            } catch (error) {
                notificationData = await fetchAllRows(() => supabase
                    .from('notifications')
                    .select(notificationFields)
                    .order('created_at', { ascending: false })
                );
            }

            if (notificationData) {
                setNotificationsAvailable(true);
                const currentRoleName = normalizeRoleName(currentUser?.role);
                const visibleNotifications = Array.from(
                    new Map(
                        (notificationData || [])
                            .filter(notification => {
                                const isRecipient = notification.recipient_username === currentUser?.username ||
                                                    normalizeRoleName(notification.recipient_role) === currentRoleName ||
                                                    normalizeRoleName(notification.recipient_role) === 'ALL';
                                if (isRecipient && !notification.recipient_deleted) {
                                    return true;
                                }
                                const isSender = notification.created_by === currentUser?.username;
                                const sentToAdmin = normalizeRoleName(notification.recipient_role) === 'ADMIN' ||
                                                    notification.recipient_username === 'admin';
                                if (isSender && sentToAdmin && !notification.sender_deleted) {
                                    return true;
                                }
                                return false;
                            })
                            .map(notification => {
                                const key = [
                                    notification.source_table || '',
                                    notification.source_id || '',
                                    notification.type || '',
                                    notification.title || '',
                                    notification.message || '',
                                    notification.recipient_username || '',
                                    notification.recipient_role || ''
                                ].join('|');
                                return [key, notification];
                            })
                    ).values()
                );
                setNotifications(visibleNotifications);
            }
        } catch (e) {
            console.warn('Notifications table might not exist yet', e);
            setNotificationsAvailable(false);
            setNotifications([]);
        }
    };

    const fetchDeleteRequestsData = async () => {
        try {
            const delData = await fetchAllRows(() => supabase
                .from('delete_requests')
                .select('id, original_table, record_id, record_name, project_name, reason, status, requested_by, created_at')
                .eq('status', 'pending')
                .order('created_at', { ascending: false })
            );
            setDeleteRequests(delData || []);
            await syncDeleteRequestNotifications(delData || []);
            await cleanupStaleDeleteRequestNotifications(delData || []);
        } catch (e) {
            console.warn('delete_requests table might not exist yet', e);
        }
    };

    const fetchActivityLogsData = async () => {
        const currentRole = currentUser?.role?.toUpperCase?.() || '';
        const isAdminUser = currentRole === 'ADMIN';
        if (isAdminUser) {
            try {
                const logsData = await fetchAllRows(() => supabase
                    .from('activity_logs')
                    .select('id, username, action_type, module, description, project_name, created_at')
                    .order('created_at', { ascending: false })
                );
                setActivityLogs(logsData || []);
            } catch (e) {
                console.warn('Activity logs table might not exist yet', e);

            }
        } else {
            setActivityLogs([]);
        }
    };

    const fetchData = async (showLoading = true, force = false) => {
        console.log("fetchData called, showLoading:", showLoading);
        if (showLoading) setIsLoading(true);
        try {
            const tasks = [
                ['công trình', fetchProjectsData],
                ['giao dịch', fetchTransactionsData],
                ['doanh thu', fetchIncomesData],
                ['đề nghị thanh toán', fetchApprovalRequestsData],
                ['công nợ đối tác', fetchPartnerDebtsData],
                ['hóa đơn dự kiến', fetchExpectedInvoicesData],
                ['đề nghị xóa', fetchDeleteRequestsData],
                ['nhật ký hoạt động', fetchActivityLogsData]
            ];

            const tabTaskMap = {
                home: [fetchProjectsData, fetchTransactionsData, fetchIncomesData, fetchApprovalRequestsData, fetchPartnerDebtsData, fetchExpectedInvoicesData, fetchDeleteRequestsData, fetchActivityLogsData],
                dashboard: [fetchProjectsData, fetchTransactionsData, fetchIncomesData, fetchDeleteRequestsData],
                'expense-summary': [fetchProjectsData, fetchTransactionsData],
                'revenue-cost': [fetchProjectsData, fetchTransactionsData, fetchIncomesData],
                history: [fetchProjectsData, fetchTransactionsData, fetchDeleteRequestsData],
                input: [fetchProjectsData, fetchTransactionsData, fetchIncomesData, fetchDeleteRequestsData],
                'partner-debts': [fetchProjectsData, fetchPartnerDebtsData, fetchApprovalRequestsData, fetchDeleteRequestsData],
                'customer-debts': [fetchProjectsData, fetchIncomesData],
                dntt: [fetchProjectsData, fetchTransactionsData, fetchApprovalRequestsData, fetchDeleteRequestsData],
                approvals: [fetchProjectsData, fetchTransactionsData, fetchApprovalRequestsData, fetchDeleteRequestsData],
                'dntt-approvals': [fetchProjectsData, fetchTransactionsData, fetchApprovalRequestsData, fetchDeleteRequestsData],
                'expected-invoices': [fetchProjectsData, fetchExpectedInvoicesData],
                'project-detail': [fetchProjectsData, fetchTransactionsData, fetchIncomesData, fetchApprovalRequestsData, fetchPartnerDebtsData],
                projects: [fetchProjectsData],
                'delete-approvals': [fetchProjectsData, fetchDeleteRequestsData],
                users: [fetchProjectsData, fetchActivityLogsData]
            };
            const allowedTasks = new Set(tabTaskMap[activeTab] || [fetchProjectsData]);
            const selectedTasks = tasks.filter(([, task]) => allowedTasks.has(task));
            const tasksToLoad = force
                ? selectedTasks
                : selectedTasks.filter(([label]) => !loadedDataSourcesRef.current.has(label));
            const dataResults = await Promise.allSettled(
                tasksToLoad.map(([label, task]) => withTimeout(task(), label, SLOW_SOURCE_LABELS.includes(label) ? SLOW_SOURCE_TIMEOUT_MS : DATA_FETCH_TIMEOUT_MS))
            );
            dataResults.forEach((result, index) => {
                if (result.status === 'fulfilled') {
                    loadedDataSourcesRef.current.add(tasksToLoad[index][0]);
                }
            });
            let notificationResult = { status: 'fulfilled' };
            if (force || !loadedDataSourcesRef.current.has('thông báo')) {
                notificationResult = await withTimeout(fetchNotificationsData(), 'thông báo')
                    .then(() => ({ status: 'fulfilled' }))
                    .catch(reason => ({ status: 'rejected', reason }));
                if (notificationResult.status === 'fulfilled') {
                    loadedDataSourcesRef.current.add('thông báo');
                }
            }
            const results = [
                ...dataResults,
                notificationResult
            ];
            const labels = [...tasksToLoad.map(([label]) => label), 'thông báo'];

            const failedLabels = results
                .map((result, index) => result.status === 'rejected' ? labels[index] : null)
                .filter(Boolean);

            if (failedLabels.length > 0) {
                console.warn('Some data sources failed or timed out:', failedLabels, results);
                showToast(`Một số dữ liệu tải chậm/lỗi: ${failedLabels.join(', ')}`, 'error');
            }
        } catch (error) {
            console.error(error);
            showToast('Lỗi kết nối Database!', 'error');
        } finally {
            if (showLoading) setIsLoading(false);
        }
    };

    const handleSaveSystemConfig = async (newConfig) => {
        try {
            setSystemConfig(newConfig);
            const { data: existingUser } = await supabase.from('users').select('id').eq('username', '__system_config__').maybeSingle();
            
            if (existingUser) {
                await supabase.from('users').update({ phone: JSON.stringify(newConfig) }).eq('id', existingUser.id);
            } else {
                await supabase.from('users').insert([{
                    id: 'sys_' + Date.now(),
                    username: '__system_config__',
                    password: '123',
                    name: 'System Config',
                    role: 'SYSTEM',
                    phone: JSON.stringify(newConfig),
                    is_locked: true,
                    can_view_finance: false
                }]);
            }
            logActivity('Cập nhật', 'Hệ thống', 'Lưu cấu hình hệ thống');
        } catch (err) {
            console.error('Error saving system config:', err);
            showToast('Lỗi khi lưu cấu hình', 'error');
        }
    };

    useEffect(() => {
        if (currentUser) {
            loadedDataSourcesRef.current.clear();
            fetchData(true, true);
        }
    }, [currentUser]);

    useEffect(() => {
        if (currentUser && activeTab !== 'home') fetchData(false);
    }, [activeTab]);



    // Supabase Realtime subscription (không dùng polling để tiết kiệm egress)
    useEffect(() => {
        if (!currentUser) return;

        const handleRealtimeChange = (table, payload) => {
            const { eventType, new: newRow, old: oldRow } = payload;
            if (table === 'transactions') {
                const normalize = (t) => ({
                    ...t,
                    code: t.code ? t.code.toString().trim().replace(',', '.') : t.code
                });
                if (eventType === 'INSERT') {
                    const norm = normalize(newRow);
                    setTransactions(prev => prev.some(x => x.id === norm.id) ? prev : [norm, ...prev]);
                } else if (eventType === 'UPDATE') {
                    const norm = normalize(newRow);
                    setTransactions(prev => prev.map(item => {
                        if (item.id !== norm.id) return item;
                        return {
                            ...item,
                            ...norm,
                            note: (norm.note !== null && norm.note !== undefined) ? norm.note : item.note
                        };
                    }));
                } else if (eventType === 'DELETE') {
                    setTransactions(prev => prev.filter(item => item.id !== oldRow.id));
                }
            } else if (table === 'incomes') {
                if (eventType === 'INSERT') {
                    setIncomes(prev => prev.some(x => x.id === newRow.id) ? prev : [newRow, ...prev]);
                } else if (eventType === 'UPDATE') {
                    setIncomes(prev => prev.map(item => item.id === newRow.id ? { ...item, ...newRow } : item));
                } else if (eventType === 'DELETE') {
                    setIncomes(prev => prev.filter(item => item.id !== oldRow.id));
                }
            } else if (table === 'approval_requests') {
                if (eventType === 'INSERT') {
                    if (newRow && !newRow.reason && newRow.id) {
                        supabase.from('approval_requests')
                            .select('id, code, title, amount, doc_type, project_name, recipient, requester, total_amount, reason, status, category, priority, notes, cashier_approved, created_by, created_at')
                            .eq('id', newRow.id)
                            .single()
                            .then(({ data }) => {
                                if (data) {
                                    setDnttList(prev => prev.some(x => x.id === data.id) ? prev.map(x => x.id === data.id ? data : x) : [data, ...prev]);
                                }
                            });
                    } else {
                        setDnttList(prev => prev.some(x => x.id === newRow.id) ? prev : [newRow, ...prev]);
                    }
                } else if (eventType === 'UPDATE') {
                    setDnttList(prev => prev.map(item => {
                        if (item.id !== newRow.id) return item;
                        return {
                            ...item,
                            ...newRow,
                            // Giữ lại nội dung TOAST (reason, notes) nếu PostgreSQL Realtime trả về null do không đổi cột này
                            reason: (newRow.reason !== null && newRow.reason !== undefined && newRow.reason !== '') 
                                ? newRow.reason 
                                : item.reason,
                            notes: (newRow.notes !== null && newRow.notes !== undefined && newRow.notes !== '')
                                ? newRow.notes
                                : item.notes
                        };
                    }));
                    if (!newRow.reason) {
                        setDnttList(prev => {
                            const existing = prev.find(x => x.id === newRow.id);
                            if (!existing?.reason) {
                                // Chỉ fetch đúng 1 bản ghi này nếu cả 2 đều không có reason để tiết kiệm tuyệt đối quota Supabase
                                supabase.from('approval_requests')
                                    .select('reason')
                                    .eq('id', newRow.id)
                                    .single()
                                    .then(({ data }) => {
                                        if (data?.reason) {
                                            setDnttList(cur => cur.map(it => it.id === newRow.id ? { ...it, reason: data.reason } : it));
                                        }
                                    });
                            }
                            return prev;
                        });
                    }
                } else if (eventType === 'DELETE') {
                    setDnttList(prev => prev.filter(item => item.id !== oldRow.id));
                }
            } else if (table === 'delete_requests') {
                if (eventType === 'INSERT') {
                    setDeleteRequests(prev => prev.some(x => x.id === newRow.id) ? prev : [newRow, ...prev]);
                } else if (eventType === 'UPDATE') {
                    setDeleteRequests(prev => prev.map(item => item.id === newRow.id ? { ...item, ...newRow } : item));
                } else if (eventType === 'DELETE') {
                    setDeleteRequests(prev => prev.filter(item => item.id !== oldRow.id));
                }
            } else if (table === 'partner_debts') {
                if (eventType === 'INSERT') {
                    setPartnerDebts(prev => prev.some(x => x.id === newRow.id) ? prev : [newRow, ...prev]);
                } else if (eventType === 'UPDATE') {
                    setPartnerDebts(prev => prev.map(item => {
                        if (item.id !== newRow.id) return item;
                        return {
                            ...item,
                            ...newRow,
                            note: (newRow.note !== null && newRow.note !== undefined) ? newRow.note : item.note,
                            notes: (newRow.notes !== null && newRow.notes !== undefined) ? newRow.notes : item.notes
                        };
                    }));
                } else if (eventType === 'DELETE') {
                    setPartnerDebts(prev => prev.filter(item => item.id !== oldRow.id));
                }
            }
            setRealtimeVersion(v => v + 1);
        };

        const tablesByTab = {
            home: ['approval_requests', 'transactions', 'incomes', 'partner_debts', 'delete_requests'],
            dashboard: ['transactions', 'incomes', 'delete_requests'],
            'expense-summary': ['transactions'],
            'revenue-cost': ['transactions', 'incomes'],
            history: ['transactions', 'delete_requests'],
            input: ['transactions', 'incomes', 'delete_requests'],
            'partner-debts': ['approval_requests', 'partner_debts', 'delete_requests'],
            'customer-debts': ['incomes'],
            dntt: ['approval_requests', 'transactions', 'delete_requests'],
            approvals: ['approval_requests', 'transactions', 'delete_requests'],
            'dntt-approvals': ['approval_requests', 'transactions', 'delete_requests'],
            'project-detail': ['approval_requests', 'transactions', 'incomes', 'partner_debts'],
            'delete-approvals': ['delete_requests']
        };
        let channel = supabase.channel(`realtime-sync-${activeTab}`);
        (tablesByTab[activeTab] || []).forEach((table) => {
            channel = channel.on('postgres_changes', { event: '*', schema: 'public', table }, (p) => handleRealtimeChange(table, p));
        });
        channel.subscribe();

        return () => {
            supabase.removeChannel(channel);
        };
    }, [currentUser, activeTab]);

    useEffect(() => {
        if (!currentUser || !notificationsAvailable) return;

        let notificationTimer = null;
        const refreshNotifications = () => {
            if (notificationTimer) clearTimeout(notificationTimer);
            notificationTimer = setTimeout(() => {
                fetchNotificationsData();
                setRealtimeVersion(v => v + 1);
            }, 500);
        };

        const notificationChannel = supabase
            .channel('notifications-sync')
            .on('postgres_changes', { event: '*', schema: 'public', table: 'notifications' }, refreshNotifications)
            .subscribe((status) => {
                if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
                    console.warn('Notifications realtime is not available:', status);
                }
            });

        return () => {
            if (notificationTimer) clearTimeout(notificationTimer);
            supabase.removeChannel(notificationChannel);
        };
    }, [currentUser, notificationsAvailable]);

    useEffect(() => {
        if (!currentUser || notifications.length === 0) return;

        const latestUnread = notifications.find(item => {
            const currentRoleName = normalizeRoleName(currentUser?.role);
            const isRecipient = item.recipient_username === currentUser?.username ||
                                normalizeRoleName(item.recipient_role) === currentRoleName ||
                                normalizeRoleName(item.recipient_role) === 'ALL';
            return isRecipient && !item.is_read;
        });

        if (!latestUnread || latestUnread.id === lastToastNotificationId) return;

        setLastToastNotificationId(latestUnread.id);
        showToast(latestUnread.title || 'Có thông báo mới', 'success');
    }, [notifications, currentUser, lastToastNotificationId]);

    const [editTransaction, setEditTransaction] = useState(null);
    const [incomeTableCols, setIncomeTableCols] = useState({
        ngayHd: true, ngayTt: true, dot: true, soHd: true, truocThue: true, vat: true, sauThue: true, thucNhanHstt: true, canTru: true, thucNhanThucTe: true, thucNhanGomCanTru: true
    });

    const [isPasting, setIsPasting] = useState(false);
    const [pasteText, setPasteText] = useState('');

    const handleConfirmImport = async (processedTransactions) => {
        setIsLoading(true);
        try {
            const { data, error } = await supabase.from('transactions').insert(processedTransactions).select();
            if (error) throw error;
            showToast(`Đã nhập thành công ${processedTransactions.length} dòng dữ liệu!`);
            logActivity('Thêm', 'Giao dịch', `Nhập từ Excel ${processedTransactions.length} dòng`, processedTransactions[0]?.project_name);
            setPasteText('');
            setIsPasting(false);
            if (data && data.length > 0) {
                const normalizedTransData = data.map(t => ({
                    ...t,
                    code: t.code ? t.code.toString().trim().replace(',', '.') : t.code
                }));
                setTransactions(prev => [...normalizedTransData, ...prev]);
            }
        } catch (error) {
            showToast('Lỗi khi lưu dữ liệu vào Database!', 'error');
        } finally {
            setIsLoading(false);
        }
    };

    const handleAddData = async (type, data, editId = null) => {
        setIsLoading(true);
        try {
        // UI validation can be stale after the page has been open for a while.
        // Enforce the HSTT ceiling again at the save boundary for both new and edited receipts.
        if (type === 'INCOME_REAL') {
            const { data: storedPhaseRows, error: phaseLookupError } = await supabase
                .from('incomes')
                .select('id, project_name, phase, date, created_at, amount, post_tax_amount, note')
                .eq('project_name', data.project_name)
                .eq('phase', data.phase);
            if (phaseLookupError) throw phaseLookupError;

            const phaseRows = storedPhaseRows || incomes.filter(i =>
                i.project_name === data.project_name && i.phase === data.phase
            );
            const invoiceRows = phaseRows
                .filter(i => getIncomeType(i) === 'INCOME_INVOICE')
                .sort((a, b) => new Date(b.date || b.created_at || 0) - new Date(a.date || a.created_at || 0));

            let expected = 0;
            for (const invoice of invoiceRows) {
                try {
                    const metadata = JSON.parse(invoice.note || '{}');
                    if (Object.prototype.hasOwnProperty.call(metadata, 'actual_received_amount')) {
                        expected = Number(metadata.actual_received_amount) || 0;
                        break;
                    }
                } catch (e) {}
                expected = Number(invoice.post_tax_amount || invoice.amount) || 0;
                if (expected > 0) break;
            }

            const received = phaseRows
                .filter(i => getIncomeType(i) === 'INCOME_REAL' && i.id !== editId)
                .reduce((sum, income) => sum + getIncomeActualAmount(income), 0);
            const newReceipt = (Number(data.actual_received_amount) || 0) + (Number(data.deduction_amount) || 0);

            if (expected > 0 && newReceipt > expected - received) {
                showToast(`Khoản thu vượt số còn lại theo HSTT (${formatCurrency(Math.max(0, expected - received))}).`, 'error');
                return;
            }
        }
            if (type === 'EXPENSE' || type === 'OFFICE_INCOME') {
                const getAccountCodeOnly = (value = '') => String(value || '').split('-')[0].trim();
                const isCode131 = type === 'EXPENSE' && String(data.code || '').trim() === '131';
                const expenseAmount = data.debit || data.post_tax_amount || 0;

                let payload;
                let dual131Payload = null;

                if (isCode131) {
                    const rawNote = data.note || '';
                    const chiNote = rawNote.startsWith('[CHI]') ? rawNote : `[CHI] ${rawNote}`.trim();
                    const thuNote = rawNote.startsWith('[THU]') ? rawNote : `[THU] ${rawNote}`.trim();

                    // Dòng Chi (Nợ): code 622, đối ứng 131
                    payload = {
                        project_name: data.project_name,
                        accounting_date: data.accounting_date,
                        invoice_date: data.invoice_date || null,
                        invoice_no: data.invoice_no || '',
                        recipient: data.recipient || '',
                        code: '622',
                        corresponding_account: '131',
                        debit: expenseAmount,
                        credit: 0,
                        note: chiNote,
                        created_by: data.creator || currentUser.username
                    };
                    // Dòng Thu (Có): code 131, đối ứng 622
                    dual131Payload = {
                        project_name: data.project_name,
                        accounting_date: data.accounting_date,
                        invoice_date: data.invoice_date || null,
                        invoice_no: data.invoice_no || '',
                        recipient: data.recipient || '',
                        code: '131',
                        corresponding_account: '622',
                        debit: 0,
                        credit: expenseAmount,
                        note: thuNote,
                        created_by: data.creator || currentUser.username
                    };
                } else {
                    payload = {
                        project_name: data.project_name, accounting_date: data.accounting_date, invoice_date: data.invoice_date || null, invoice_no: data.invoice_no || '', recipient: data.recipient || '', corresponding_account: type === 'OFFICE_INCOME' ? getAccountCodeOnly(data.credit_account === 'Khác' ? data.custom_credit_account : data.credit_account) : getAccountCodeOnly(data.corresponding_account || ''), code: type === 'OFFICE_INCOME' ? getAccountCodeOnly(data.debit_account === 'Khác' ? data.custom_debit_account : data.debit_account) : getAccountCodeOnly(data.code), debit: type === 'OFFICE_INCOME' ? data.office_amount : data.debit, note: data.note || (type === 'OFFICE_INCOME' ? 'Thu văn phòng' : ''), created_by: data.creator || currentUser.username
                    };
                }
                
                const shouldCreateRecoveryRow = type === 'EXPENSE' && !isCode131 && ['6413', '6418'].includes(String(data.code || ''));
                const recoveryPayload = shouldCreateRecoveryRow ? {
                    ...payload,
                    code: payload.corresponding_account || getAccountCodeOnly(data.corresponding_account || ''),
                    corresponding_account: '111',
                    debit: 0,
                    credit: data.debit || 0,
                    note: `[Thu] ${data.note || ''}`.trim()
                } : null;

                if (editId) {
                    if (type === 'EXPENSE' && !isCode131) { payload.credit = 0; payload.debit = data.debit || 0; }
                    const { data: updatedRow, error } = await supabase.from('transactions').update(payload).eq('id', editId).select().single();
                    if (error) throw error;
                    if (updatedRow) setTransactions(prev => prev.map(t => t.id === editId ? { ...updatedRow, code: updatedRow.code ? updatedRow.code.toString().trim().replace(',', '.') : updatedRow.code } : t));

                    // Auto sync invoice_no & invoice_date to material_orders if linked
                    if ((payload.invoice_no || payload.invoice_date) && payload.project_name && payload.note) {
                        try {
                            const parsePhase = (text = '') => {
                                const match = text.match(/(?:ĐỢT|Đợt|đợt)\s*(\d+|MUA HỘ|ORDER HỘ)/i);
                                if (match) {
                                    const p = match[1].trim();
                                    return /^\d+$/.test(p) ? 'ĐỢT ' + p : p.toUpperCase();
                                }
                                return '';
                            };
                            const norm = (s = '') => (s || '').toLowerCase().replace(/[^a-z0-9]/g, '');
                            const targetPhase = parsePhase(payload.note);
                            const targetProj = norm(payload.project_name);

                            if (targetPhase && targetProj) {
                                const { data: mOrders } = await supabase.from('material_orders').select('*');
                                if (mOrders) {
                                    const matchedOrd = mOrders.find(o => {
                                        const oProj = norm(o.project_name);
                                        if (!oProj || !targetProj || (!oProj.includes(targetProj) && !targetProj.includes(oProj))) return false;
                                        const oPhase = parsePhase(o.order_phase) || o.order_phase;
                                        return oPhase && oPhase.toUpperCase() === targetPhase.toUpperCase();
                                    });

                                    if (matchedOrd) {
                                        let invs = Array.isArray(matchedOrd.invoices) ? [...matchedOrd.invoices] : [];
                                        if (invs.length === 0) {
                                            invs = [{ number: payload.invoice_no || '', date: payload.invoice_date || '', pdf_url: '' }];
                                        } else {
                                            invs[0] = {
                                                ...invs[0],
                                                number: payload.invoice_no || invs[0].number || '',
                                                date: payload.invoice_date || invs[0].date || ''
                                            };
                                        }
                                        await supabase.from('material_orders').update({
                                            invoice_number: payload.invoice_no || matchedOrd.invoice_number,
                                            invoice_date: payload.invoice_date || matchedOrd.invoice_date,
                                            invoices: invs
                                        }).eq('id', matchedOrd.id);
                                    }
                                }
                            }
                                                } catch (errSync) {
                            console.error('Error syncing transaction invoice to material order:', errSync);
                        }
                    }
                } else {
                    const rowsToInsert = isCode131 ? [payload, dual131Payload] : (recoveryPayload ? [payload, recoveryPayload] : [payload]);
                    const { data: newRows, error } = await supabase.from('transactions').insert(rowsToInsert).select();
                    if (error) throw error;
                    if (newRows?.length) {
                        const normalizedRows = newRows.map(row => ({
                            ...row,
                            code: row.code ? row.code.toString().trim().replace(',', '.') : row.code
                        }));
                        setTransactions(prev => [...normalizedRows, ...prev]);
                    }
                }
            } else {
                const isReal = type === 'INCOME_REAL';
                const payload = {
                    project_name: data.project_name, date: data.accounting_date, phase: data.phase, amount: isReal ? 0 : (data.amount || 0), vat_amount: isReal ? 0 : (data.vat_amount || 0), post_tax_amount: isReal ? 0 : (data.post_tax_amount || data.amount || 0), is_paid: isReal ? true : false, note: JSON.stringify({ type_data: isReal ? 'INCOME_REAL' : 'INCOME_INVOICE', text: data.note || '', actual_received_amount: data.actual_received_amount || 0, deduction_amount: data.deduction_amount || 0, invoice_no: data.invoice_no || '', voucher_no: data.voucher_no || '', invoice_date: data.invoice_date || '', due_date: data.due_date || '', is_due_date_manual: !!data.is_due_date_manual, is_offset: !!data.is_offset, is_advance: !!data.is_advance, is_gtbl: !!data.is_gtbl, is_settlement: !!data.is_settlement }), created_by: data.creator || currentUser.username
                };
                if (editId) {
                    const originalData = incomes.find(i => i.id === editId);
                    let isOriginalReal = false;
                    if (originalData) {
                        try {
                            const parsedNote = JSON.parse(originalData.note);
                            isOriginalReal = parsedNote.type_data ? parsedNote.type_data === 'INCOME_REAL' : (originalData.post_tax_amount === 0 && originalData.amount === 0);
                        } catch(e) {
                            isOriginalReal = (originalData.post_tax_amount === 0 && originalData.amount === 0);
                        }
                    }
                    if (isReal !== isOriginalReal) {
                        const { data: newRow, error } = await supabase.from('incomes').insert([payload]).select().single();
                        if (error) throw error;
                        if (newRow) setIncomes(prev => [newRow, ...prev]);
                    } else {
                        const { data: updatedRow, error } = await supabase.from('incomes').update(payload).eq('id', editId).select().single();
                        if (error) throw error;
                        if (updatedRow) setIncomes(prev => prev.map(i => i.id === editId ? updatedRow : i));
                    }
                } else {
                    const { data: newRow, error } = await supabase.from('incomes').insert([payload]).select().single();
                    if (error) throw error;
                    if (newRow) setIncomes(prev => [newRow, ...prev]);
                }
            }
            showToast('Đã lưu dữ liệu thành công!');
            logActivity(editId ? 'Cập nhật' : 'Thêm', type === 'EXPENSE' ? 'Chi phí' : (type === 'OFFICE_INCOME' ? 'Thu văn phòng' : 'Thu tiền'), type === 'EXPENSE' ? `Chi phí: ${data.debit} - ${data.note}${data.recipient ? ` (Người nhận: ${data.recipient})` : ''}` : (type === 'OFFICE_INCOME' ? `Thu VP: ${data.office_amount}` : `Thu đợt ${data.phase}: ${data.amount || data.actual_received_amount}`), data.project_name);
            setEditTransaction(null);
            if (previousTab && type !== 'INCOME_REAL') {
                setActiveTab(previousTab);
                setPreviousTab(null);
            }
        } catch (error) {
            showToast('Lỗi khi lưu dữ liệu!', 'error');
        } finally {
            setIsLoading(false);
        }
    };
    const handleEditTransaction = (t) => {
        let typeStr = 'EXPENSE';
        if (t.phase) {
            typeStr = 'INCOME_INVOICE';
            try {
                const parsedNote = JSON.parse(t.note);
                if (parsedNote.type_data) {
                    typeStr = parsedNote.type_data;
                } else if (t.post_tax_amount === 0 && t.amount === 0) {
                    typeStr = 'INCOME_REAL';
                }
            } catch(e) {
                if (t.post_tax_amount === 0 && t.amount === 0) typeStr = 'INCOME_REAL';
            }
        } else if (t.office_amount !== undefined) {
            typeStr = 'OFFICE_INCOME';
        }
        setEditTransaction({ ...t, type: typeStr });
        setPreviousTab(activeTab);
        setActiveTab('input');
    };

    const handleProjectDoubleClick = (projectName) => {
        setSelectedProject(projectName);
        setActiveTab('project-detail');
    };


    const handleTogglePhasePaid = async (projectName, phase, isFullyPaid) => {
        setIsLoading(true);
        try {
            const { error } = await supabase
                .from('incomes')
                .update({ is_paid: !isFullyPaid })
                .eq('project_name', projectName)
                .eq('phase', phase);
            
            if (error) throw error;
            showToast(`Đã ${!isFullyPaid ? 'xác nhận thu tiền' : 'hủy xác nhận thu tiền'} đợt ${phase}!`);
            logActivity('Cập nhật', 'Thu tiền', `${!isFullyPaid ? 'Xác nhận thu tiền' : 'Hủy xác nhận thu tiền'} đợt ${phase}`, projectName);
            fetchData();
        } catch (error) {
            console.error(error);
            showToast('Lỗi khi cập nhật trạng thái thu tiền!', 'error');
        } finally {
            setIsLoading(false);
        }
    };

    const handleUpsertProject = async (data, isEdit) => {
        const currentRoleName = normalizeRoleName(currentUser?.role);
        const canCreateProject = currentRoleName === 'ADMIN' || currentRoleName === 'QS TRUONG' || (currentRoleName.startsWith('QS TR') && currentRoleName.endsWith('NG'));
        if (!isEdit && !canCreateProject) {
            showToast('Chỉ Admin hoặc QS Trưởng mới có quyền thêm công trình mới!', 'error');
            return false;
        }
        setIsLoading(true);
        try {
            const projectPayload = {
                name: (data.name || '').trim(),
                contract_no: JSON.stringify({
                    main_contract: data.main_contract || '',
                    sub_contracts: data.sub_contracts || []
                }),
                contract_value_after_tax: Number(data.contract_value_after_tax) || 0,
                advance_value: Number(data.advance_value) || 0,
                debt_to_collect: Number(data.debt_to_collect) || 0,
                plhds: (data.plhd_list || []).map((value) => Number(value) || 0),
                address: data.address || '',
                cht_name: (data.cht_list || []).map(c => c.name).filter(Boolean).join(', '),
                cht_phone: (data.cht_list || []).map(c => c.phone).filter(Boolean).join(', '),
                project_type: data.project_type || 'TRỰC TIẾP ORDER',
                status: data.status || 'Doing',
                general_contractor: data.general_contractor || '',
                investor: data.investor || '',
                settlement_value: Number(data.settlement_value) || 0,
                gtbl_value: Number(data.gtbl_value) || 0
            };

            if (!projectPayload.name) {
                throw new Error('Vui long nhap ten cong trinh.');
            }

            if (isEdit) {
                if (data.original_name && projectPayload.name !== data.original_name) {
                    if (currentRoleName !== 'ADMIN') {
                        showToast('Chỉ Admin mới có quyền đổi tên công trình!', 'error');
                        return false;
                    }
                    // Changing name requires INSERT new, UPDATE relations, DELETE old because of foreign key constraints
                    const { error: insertError } = await supabase.from('projects').insert([projectPayload]);
                    if (insertError) {
                        console.error('Insert error during rename:', insertError);
                        throw new Error('Tên công trình mới đã tồn tại hoặc lỗi dữ liệu.');
                    }

                    await Promise.all([
                        supabase.from('transactions').update({ project_name: projectPayload.name }).eq('project_name', data.original_name),
                        supabase.from('incomes').update({ project_name: projectPayload.name }).eq('project_name', data.original_name),
                        supabase.from('approval_requests').update({ project_name: projectPayload.name }).eq('project_name', data.original_name),
                        supabase.from('partner_debts').update({ project_name: projectPayload.name }).eq('project_name', data.original_name),
                        supabase.from('material_orders').update({ project_name: projectPayload.name }).eq('project_name', data.original_name),
                        supabase.from('material_warehouse').update({ project_name: projectPayload.name }).eq('project_name', data.original_name),
                        supabase.from('material_templates').update({ project_name: projectPayload.name }).eq('project_name', data.original_name),
                        supabase.from('expected_invoices').update({ project_name: projectPayload.name, projectName: projectPayload.name }).or(`projectName.eq.${data.original_name},project_name.eq.${data.original_name}`),
                        supabase.from('delete_requests').update({ project_name: projectPayload.name }).eq('project_name', data.original_name)
                    ]);

                    const { error: deleteError } = await supabase.from('projects').delete().eq('name', data.original_name);
                    if (deleteError) {
                        console.error('Delete old project error:', deleteError);
                        throw deleteError;
                    }
                } else {
                    const { error } = await supabase.from('projects').update(projectPayload).eq('name', data.original_name || projectPayload.name);
                    if (error) throw error;
                }
            } else {
                const { error } = await supabase.from('projects').insert([projectPayload]);
                if (error) throw error;
            }

            showToast('Đã cập nhật thông tin công trình!');
            logActivity(isEdit ? 'Sửa' : 'Thêm', 'Công trình', isEdit ? `Cập nhật thông tin: ${data.name}` : `Tạo mới: ${data.name}`, data.name);
            loadedDataSourcesRef.current.clear();
            await fetchData(false, true);
            return true;
        } catch (error) {
            const errorInfo = {
                message: error?.message || '',
                details: error?.details || '',
                hint: error?.hint || '',
                code: error?.code || ''
            };
            const readableError = Object.values(errorInfo).filter(Boolean).join(' - ') || 'Khong co chi tiet loi tu Supabase.';
            console.error('Error saving project:', errorInfo, error);
            showToast('Lỗi khi lưu công trình! ' + readableError, 'error');
        } finally {
            setIsLoading(false);
        }
    };
    const handleDeleteProject = async (name) => {
        setIsLoading(true);
        try {
            // Backup to trash first
            await moveToTrash('transactions', 'project_name', name);
            await moveToTrash('incomes', 'project_name', name);
            await moveToTrash('approval_requests', 'project_name', name);
            await moveToTrash('partner_debts', 'project_name', name);
            await moveToTrash('material_orders', 'project_name', name);
            await moveToTrash('material_warehouse', 'project_name', name);
            await moveToTrash('material_templates', 'project_name', name);
            await moveToTrash('expected_invoices', 'projectName', name);
            await moveToTrash('delete_requests', 'project_name', name);
            await moveToTrash('projects', 'name', name);

            // Xóa dữ liệu ở các bảng liên quan (nếu có)
            await Promise.all([
                supabase.from('transactions').delete().eq('project_name', name),
                supabase.from('incomes').delete().eq('project_name', name),
                supabase.from('approval_requests').delete().eq('project_name', name),
                supabase.from('partner_debts').delete().eq('project_name', name),
                supabase.from('material_orders').delete().eq('project_name', name),
                supabase.from('material_warehouse').delete().eq('project_name', name),
                supabase.from('material_templates').delete().eq('project_name', name),
                supabase.from('expected_invoices').delete().or(`projectName.eq.${name},project_name.eq.${name}`),
                supabase.from('delete_requests').delete().eq('project_name', name)
            ]);

            // Xóa công trình chính
            const { error } = await supabase.from('projects').delete().eq('name', name);
            if (error) throw error;
            
            showToast('Đã chuyển công trình vào thùng rác!');
            logActivity('Xóa', 'Công trình', `Xóa công trình: ${name}`, name);
            if (selectedProject === name) setSelectedProject('');
            loadedDataSourcesRef.current.clear();
            await fetchData(false, true);
        } catch (error) {
            console.error('Delete Error:', error);
            // Nếu lỗi do khóa ngoại hoặc bảng không tồn tại, vẫn cố gắng fetch lại
            showToast('Lỗi khi xóa công trình! Vui lòng kiểm tra lại dữ liệu liên quan.', 'error');
            loadedDataSourcesRef.current.delete('công trình');
            await fetchProjectsData();
        } finally {
            setIsLoading(false);
        }
    };

    const handleCopyTable = (tableId) => {
        const table = document.getElementById(tableId);
        if (!table) return;
        
        // Chuyển đổi bảng thành dạng Tab-Separated Values (TSV) để dán vào Excel chuẩn nhất
        let tsv = [];
        const rows = table.querySelectorAll('tr');
        rows.forEach(row => {
            let rowData = [];
            // Lấy tất cả th và td, bỏ cột cuối (Thao tác)
            const cells = Array.from(row.querySelectorAll('th, td'));
            const dataCells = cells.slice(0, cells.length - 1);
            
            dataCells.forEach(cell => {
                // Bỏ qua các element input/filter trong header
                let text = cell.innerText.split('\n')[0].trim();
                rowData.push(text);
            });
            tsv.push(rowData.join('\t'));
        });

        const tsvString = tsv.join('\n');
        navigator.clipboard.writeText(tsvString).then(() => {
            showToast('Đã copy dữ liệu chuẩn Excel!');
        }).catch(err => {
            showToast('Lỗi khi copy!', 'error');
        });
    };

    const exportTableToExcel = (tableId, filename) => {
        const originalTable = document.getElementById(tableId);
        if (!originalTable) return;
        
        const projectName = selectedProject || 'Tat_ca_cong_trinh';
        const finalFilename = `${filename}_${projectName}_${new Date().toLocaleDateString('vi-VN').replace(/\//g, '-')}`;

        const table = originalTable.cloneNode(true);
        table.querySelectorAll('input, button, svg, .filter-dropdown').forEach(el => el.remove());
        
        const isExpenseTable = tableId === 'expense-table';
        const rows = table.querySelectorAll('tr');
        rows.forEach(row => {
            if (!isExpenseTable && row.lastElementChild) row.lastElementChild.remove();
            
            Array.from(row.children).forEach(cell => {
                const excelVal = cell.getAttribute('data-excel-value');
                if (excelVal !== null) {
                    if (excelVal === '') {
                        cell.innerText = '-';
                    } else {
                        const num = Number(excelVal);
                        if (!isNaN(num)) {
                            // Format with vi-VN to get standard thousand separators (e.g. -208.185.294)
                            cell.innerText = new Intl.NumberFormat('vi-VN').format(num);
                        } else {
                            cell.innerText = excelVal;
                        }
                    }
                }
                
                if (cell.tagName === 'TH') {
                    cell.innerHTML = cell.innerText.trim().split('\n')[0];
                    cell.style.textAlign = 'center';
                } else {
                    const text = cell.innerText.trim();
                    const isCurrency = cell.classList.contains('text-right') && (text.includes('.') || text.includes(',') || !isNaN(text.replace(/\./g, '')));
                    if (!isCurrency) {
                        cell.style.msoNumberFormat = '"\\@"';
                    }
                    cell.style.verticalAlign = 'middle';
                    
                    if (cell.classList.contains('text-right')) {
                        cell.style.textAlign = 'right';
                    } else if (cell.classList.contains('text-left') || cell.classList.contains('max-w-[250px]')) {
                        cell.style.textAlign = 'left';
                    } else {
                        cell.style.textAlign = 'center';
                    }
                }
            });
        });

        const html = '\uFEFF' + `
            <html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:x="urn:schemas-microsoft-com:office:excel" xmlns="http://www.w3.org/TR/REC-html40">
            <head>
                <meta charset="utf-8">
                <style>
                    body { font-family: 'Times New Roman', serif; }
                    .header-title { font-size: 24px; font-weight: bold; color: #1e40af; text-align: center; padding: 20px 0; text-transform: uppercase; }
                    .sub-title { font-size: 14px; text-align: center; color: #64748b; padding-bottom: 20px; font-style: italic; }
                    table { border-collapse: collapse; width: 100%; }
                    th { background-color: #1e40af; color: #ffffff; font-weight: bold; border: 1px solid #94a3b8; padding: 12px 8px; text-align: center; vertical-align: middle; }
                    td { border: 1px solid #cbd5e1; padding: 10px 8px; vertical-align: middle; }
                    tr:nth-child(even) td { background-color: #f8fafc; }
                </style>
            </head>
            <body>
                <div class="header-title">BÁO CÁO CHI TIẾT CÔNG TRÌNH</div>
                <div class="sub-title">Công trình: ${projectName} | Ngày xuất: ${new Date().toLocaleString('vi-VN')}</div>
                ${table.outerHTML}
            </body>
            </html>
        `;
        
        const blob = new Blob([html], { type: 'application/vnd.ms-excel;charset=utf-8' });
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.download = finalFilename + '.xls';
        link.href = url;
        link.click();
        URL.revokeObjectURL(url);
        showToast('Đã xuất báo cáo chuyên nghiệp!');
    };

    const adjustSalaryHistoryCashOnDelete = async (txData) => {
        if (!txData || !txData.note) return;
        
        const isNotAccrued = txData.corresponding_account !== '3341' && txData.corresponding_account !== '3383';
        if (!isNotAccrued) return;

        const cleanNote = txData.note.replace(/\[ID:[a-zA-Z0-9-]+\]\s*/g, '');
        const match = cleanNote.match(/\[(CHI LƯƠNG|CỘNG KHÁC|TĂNG CA)\]\s*(.+?)\s*-\s*Kỳ\s*([0-9]{4}-[0-9]{2})/i);
        
        if (match) {
            const empName = match[2].trim();
            const monthId = match[3].trim();
            const refundAmount = Number(txData.debit) || 0;

            if (refundAmount > 0) {
                try {
                    const { data: historyRec, error: fetchError } = await supabase
                        .from('salary_history')
                        .select('*')
                        .eq('month_id', monthId)
                        .single();

                    if (!fetchError && historyRec && historyRec.employees_data) {
                        let employeesData = historyRec.employees_data;
                        if (typeof employeesData === 'string') {
                            employeesData = JSON.parse(employeesData);
                        }
                        
                        let updated = false;
                        const newEmps = employeesData.map(emp => {
                            if (emp.name && emp.name.trim() === empName) {
                                const currentCash = Number(emp.cash) || 0;
                                const newCash = Math.max(0, currentCash - refundAmount);
                                updated = true;
                                return { ...emp, cash: newCash };
                            }
                            return emp;
                        });

                        if (updated) {
                            await supabase
                                .from('salary_history')
                                .update({ 
                                    employees_data: newEmps,
                                    timestamp: new Date().toISOString()
                                })
                                .eq('month_id', monthId);
                        }
                    }
                } catch (e) {
                    console.error('Error adjusting salary history cash on delete:', e);
                }
            }
        }
    };

    const handleDeleteTransaction = async (id) => {
        const isAuthorizer = role === 'ADMIN';
        if (!isAuthorizer) {
            const tx = transactions.find(t => t.id === id);
            const amount = tx ? (tx.debit || tx.credit || 0) : 0;
            const recordName = `Giao dịch ngày ${formatDateVN(tx?.accounting_date)} — ${tx?.note || ''} (${formatCurrency(amount)} VNĐ)`;
            
            setConfirmModal({
                isOpen: true,
                title: 'Đề nghị xóa giao dịch chi',
                message: `Gửi đề nghị admin/QS trưởng xóa giao dịch chi của công trình ${tx?.project_name || ''}, ngày ${formatDateVN(tx?.accounting_date)}, số tiền ${formatCurrency(amount)} VNĐ.`,
                type: 'info',
                requireReason: true,
                reasonLabel: 'Lý do đề nghị xóa',
                reasonPlaceholder: 'Ví dụ: Nhập sai số tiền, trùng dòng, thay đổi diễn giải...',
                confirmText: 'Gửi đề nghị',
                onConfirm: async (reason) => {
                    setConfirmModal({ isOpen: false, message: '', onConfirm: null });
                    if (!reason || !reason.trim()) {
                        showToast('Vui lòng nhập lý do!', 'error');
                        return;
                    }
                    setIsLoading(true);
                    try {
                        const { error } = await supabase.from('delete_requests').insert([{
                            original_table: 'transactions',
                            record_id: id,
                            record_name: recordName,
                            requested_by: currentUser?.username || 'unknown',
                            reason: reason.trim(),
                            status: 'pending'
                        }]);
                        if (error) throw error;
                        showToast('Đã gửi đề nghị xóa giao dịch!');
                        fetchData();
                    } catch (err) {
                        showToast('Lỗi khi gửi đề nghị xóa!', 'error');
                    } finally {
                        setIsLoading(false);
                    }
                }
            });
            return;
        }

        setIsLoading(true);
        try {
            const { data: txData } = await supabase.from('transactions').select('*').eq('id', id).single();
            if (txData) {
                await adjustSalaryHistoryCashOnDelete(txData);
            }

            await moveToTrash('transactions', 'id', id);
            const { error } = await supabase.from('transactions').delete().eq('id', id);
            if (error) throw error;

            if (txData && txData.note) {
                const { data: relatedDebts } = await supabase
                    .from('partner_debts')
                    .select('id')
                    .eq('project_name', txData.project_name)
                    .ilike('note', `%${txData.note}%`);
                
                if (relatedDebts && relatedDebts.length > 0) {
                    for (const d of relatedDebts) {
                        await moveToTrash('partner_debts', 'id', d.id);
                        await supabase.from('partner_debts').delete().eq('id', d.id);
                    }
                }

                // Delete related approval_request & material_order if it's a "Đơn Vật Tư"
                const matchId = txData.note.match(/\[ID:([a-f0-9\-]{36})\]/i);
                if (matchId && matchId[1]) {
                    const reqId = matchId[1];
                    const { data: appReq } = await supabase.from('approval_requests').select('*').eq('id', reqId).single();
                    if (appReq) {
                        await moveToTrash('approval_requests', 'id', reqId);
                        await supabase.from('approval_requests').delete().eq('id', reqId);

                        if (appReq.doc_type === 'Đơn Vật Tư') {
                            try {
                                const r = JSON.parse(appReq.reason);
                                if (r.date && r.project) {
                                    const { data: moData } = await supabase.from('material_orders')
                                        .select('id, company, recipient, order_phase')
                                        .eq('project_name', r.project)
                                        .eq('order_date', r.date);
                                    
                                    if (moData && moData.length > 0) {
                                        for (const m of moData) {
                                            const matchRecipient = m.company === r.recipient || m.recipient === r.recipient || m.company === appReq.recipient || m.recipient === appReq.recipient;
                                            const matchPhase = r.orderPhase ? m.order_phase === r.orderPhase : true;
                                            if (matchRecipient && matchPhase) {
                                                await moveToTrash('material_orders', 'id', m.id);
                                                await supabase.from('material_orders').delete().eq('id', m.id);
                                            }
                                        }
                                    }
                                }
                            } catch(e) {}
                        }
                    }
                }
            }

            showToast('Đã chuyển khoản chi và công nợ liên quan vào thùng rác!');
            const amount = txData ? txData.debit : 0;
            logActivity('Xóa', 'Chi phí', `Xóa giao dịch chi (ID: ${id}) - Số tiền: ${new Intl.NumberFormat('vi-VN').format(amount)}`, txData ? txData.project_name : null);
            fetchData();
        } catch (error) {
            showToast('Lỗi khi xóa dữ liệu!', 'error');
        } finally {
            setIsLoading(false);
        }
    };

    const handleRequestDeleteTransaction = async (transaction, reason = '') => {
        if (!transaction) return;
        const cleanReason = reason.trim();
        if (!cleanReason) {
            showToast('Vui lòng nhập lý do đề nghị xóa!', 'error');
            return;
        }

        if (deleteRequests.some(req => req.original_table === 'transactions' && req.record_id === transaction.id)) {
            showToast('Giao dịch này đã có đề nghị xóa đang chờ duyệt.', 'error');
            return;
        }

        setIsLoading(true);
        try {
            const cleanNote = (transaction.note || 'không có diễn giải').replace(/\[ID:[a-zA-Z0-9-]+\]\s*/g, '');
            const amount = Number(transaction.debit) || Math.abs((Number(transaction.credit) || 0) - (Number(transaction.debit) || 0));
            const recordName = `Công trình ${transaction.project_name || 'không rõ'} - Giao dịch ngày ${formatDateVN(transaction.accounting_date)} - ${cleanNote} (${formatCurrency(amount)} VNĐ)`;

            const { error: requestError } = await supabase.from('delete_requests').insert([{
                original_table: 'transactions',
                record_id: transaction.id,
                record_name: recordName,
                requested_by: currentUser?.username || 'unknown',
                reason: cleanReason,
                status: 'pending'
            }]);
            if (requestError) throw requestError;

            const sent = await createNotifications({
                recipients: getDeleteApprovalRecipients(),
                title: 'Đề nghị xóa giao dịch chi',
                message: `${currentUser?.name || currentUser?.username} đề nghị admin xóa giao dịch chi của công trình ${transaction.project_name}, ngày ${formatDateVN(transaction.accounting_date)}, số tiền ${formatCurrency(amount)}. Lý do: ${cleanReason}.`,
                type: 'delete_request',
                sourceTable: 'transactions',
                sourceId: transaction.id,
                projectName: transaction.project_name
            });

            logActivity('Đề nghị xóa', 'Chi phí', `Đề nghị admin xóa giao dịch (ID: ${transaction.id}) - Lý do: ${cleanReason} - Số tiền: ${new Intl.NumberFormat('vi-VN').format(amount)}`, transaction.project_name);
            showToast(
                sent
                    ? 'Đã gửi đề nghị xóa tới Admin!'
                    : 'Đã lưu đề nghị xóa!',
                'success'
            );
            if (!sent) console.warn('Delete request notification was not sent, but the request was saved.');
            fetchData();
        } catch (error) {
            console.error('Error requesting transaction delete:', error);
            showToast('Lỗi khi gửi đề nghị xóa!', 'error');
        } finally {
            setIsLoading(false);
        }
    };

    const handleDeleteIncome = async (id) => {
        const isAuthorizer = role === 'ADMIN';
        if (!isAuthorizer) {
            const inc = incomes.find(i => i.id === id);
            const amount = inc ? (inc.post_tax_amount || inc.amount || 0) : 0;
            const recordName = `Khoản thu đợt ${inc?.phase || ''} công trình ${inc?.project_name || ''} (${formatCurrency(amount)} VNĐ)`;
            
            setConfirmModal({
                isOpen: true,
                title: 'Đề nghị xóa khoản thu',
                message: `Gửi đề nghị admin/QS trưởng xóa khoản thu đợt ${inc?.phase || ''} của công trình ${inc?.project_name || ''} với số tiền ${formatCurrency(amount)} VNĐ.`,
                type: 'info',
                requireReason: true,
                reasonLabel: 'Lý do đề nghị xóa',
                reasonPlaceholder: 'Ví dụ: Nhập sai đợt thanh toán, trùng dòng, thay đổi số tiền...',
                confirmText: 'Gửi đề nghị',
                onConfirm: async (reason) => {
                    setConfirmModal({ isOpen: false, message: '', onConfirm: null });
                    if (!reason || !reason.trim()) {
                        showToast('Vui lòng nhập lý do!', 'error');
                        return;
                    }
                    setIsLoading(true);
                    try {
                        const { error } = await supabase.from('delete_requests').insert([{
                            original_table: 'incomes',
                            record_id: id,
                            record_name: recordName,
                            requested_by: currentUser?.username || 'unknown',
                            reason: reason.trim(),
                            status: 'pending'
                        }]);
                        if (error) throw error;
                        showToast('Đã gửi đề nghị xóa khoản thu!');
                        fetchData();
                    } catch (err) {
                        showToast('Lỗi khi gửi đề nghị xóa!', 'error');
                    } finally {
                        setIsLoading(false);
                    }
                }
            });
            return;
        }

        setIsLoading(true);
        try {
            const incomeToTrash = incomes.find(i => i.id === id);
            const projectName = incomeToTrash ? incomeToTrash.project_name : null;
            const phase = incomeToTrash ? incomeToTrash.phase : '';

            await moveToTrash('incomes', 'id', id);
            const { error } = await supabase.from('incomes').delete().eq('id', id);
            if (error) throw error;
            showToast('Đã chuyển khoản thu vào thùng rác!');
            let amountStr = 0;
            if (incomeToTrash) {
                if (incomeToTrash.post_tax_amount === 0 && incomeToTrash.amount === 0) {
                    try { amountStr = JSON.parse(incomeToTrash.note || '{}').actual_received_amount || 0; } catch(e) {}
                } else {
                    amountStr = incomeToTrash.post_tax_amount || incomeToTrash.amount || 0;
                }
            }
            logActivity('Xóa', 'Thu tiền', `Xóa giao dịch thu ${phase ? `đợt ${phase} ` : ''}(ID: ${id}) - Số tiền: ${new Intl.NumberFormat('vi-VN').format(amountStr)}`, projectName);
            fetchData();
        } catch (error) {
            showToast('Lỗi khi xóa dữ liệu thu!', 'error');
        } finally {
            setIsLoading(false);
        }
    };

    const handleToggleIncomeStatus = async (id, currentStatus) => {
        setIsLoading(true);
        try {
            const { error } = await supabase.from('incomes').update({ is_paid: !currentStatus }).eq('id', id);
            if (error) throw error;
            showToast(`Đã cập nhật trạng thái thành: ${!currentStatus ? 'Đã thu' : 'Chưa thu'}!`);
            logActivity('Cập nhật', 'Thu tiền', `Đổi trạng thái (ID: ${id}) thành: ${!currentStatus ? 'Đã thu' : 'Chưa thu'}`);
            fetchData();
        } catch (error) {
            showToast('Lỗi khi cập nhật trạng thái thu!', 'error');
        } finally {
            setIsLoading(false);
        }
    };

    const handleDeleteAllTransactions = async (pass) => {
        if (!selectedProject) {
            showToast('Vui lòng chọn một công trình cụ thể!', 'error');
            return;
        }

        if (pass !== currentUser.password) {
            alert('Mật khẩu không chính xác! Hủy thao tác xóa.');
            return;
        }

        setIsLoading(true);
        try {
            await moveToTrash('transactions', 'project_name', selectedProject);
            const { error } = await supabase.from('transactions').delete().eq('project_name', selectedProject);
            if (error) throw error;
            showToast(`Đã xóa toàn bộ dữ liệu giao dịch của công trình ${selectedProject}!`);
            logActivity('Xóa', 'Chi phí', `Xóa toàn bộ giao dịch của công trình`, selectedProject);
            fetchData();
        } catch (error) {
            showToast('Lỗi khi xóa dữ liệu!', 'error');
        } finally {
            setIsLoading(false);
        }
    };

    const handleSaveTransactionValue = async (projectName, valueStr, code, titleNote) => {
        const rawStr = (valueStr !== null && valueStr !== undefined) ? String(valueStr).trim() : '';
        const parsed = parseVietnameseNumber(rawStr);
        const num = Number(parsed);
        const isNum = rawStr !== '' && !isNaN(num) && parsed !== '';
        const val = isNum ? num : 0;
        const noteToSave = isNum ? (rawStr || titleNote) : rawStr;

        const existing = transactions.find(t => t.project_name === projectName && t.code === code);
        setIsLoading(true);
        try {
            if (existing) {
                await supabase.from('transactions').update({ debit: val, note: noteToSave }).eq('id', existing.id);
            } else {
                await supabase.from('transactions').insert([{
                    project_name: projectName,
                    accounting_date: new Date().toISOString().split('T')[0],
                    code: code,
                    debit: val,
                    note: noteToSave,
                    created_by: currentUser.username
                }]);
            }
            logActivity('Cập nhật', 'Giao dịch', `Cập nhật dữ liệu đặc biệt (${code}): ${rawStr}`, projectName);
            fetchData();
        } catch (err) {
            showToast('Lỗi khi lưu dữ liệu', 'error');
        } finally {
            setIsLoading(false);
        }
    };

    const handleSaveRemainingCost = async (projectName, valueStr) => {
        await handleSaveTransactionValue(projectName, valueStr, 'EXPECTED_COST', 'Chi phí còn lại (Dự trù)');
    };

    const handleAddDNTT = async (data) => {
        setIsLoading(true);
        try {
            const { data: createdRequest, error } = await supabase.from('approval_requests').insert([{
                ...data,
                created_by: currentUser.username,
                status: STATUSES.WAITING_QS
            }]).select('id').single();
            if (error) throw error;
            if (isFieldDnttCreatorRole(currentUser?.role)) {
                await createNotifications({
                    recipients: getCostAccountingRecipients(),
                    title: 'ĐNTT mới từ công trình',
                    message: `${currentUser?.name || currentUser?.username} vừa tạo ${data.doc_type} cho công trình ${data.project_name} - ${data.recipient || 'chưa có đối tượng'} (${formatCurrency(data.total_amount || 0)}).`,
                    type: 'dntt_created',
                    sourceTable: 'approval_requests',
                    sourceId: createdRequest?.id,
                    projectName: data.project_name
                });
            }
            showToast('Đã gửi yêu cầu phê duyệt!');
            logActivity('Thêm', 'Đề nghị thanh toán', `Tạo yêu cầu: ${data.doc_type} - ${data.recipient}`, data.project_name);
            await fetchData();
        } catch (error) {
            showToast('Lỗi khi gửi yêu cầu!', 'error');
        } finally {
            setIsLoading(false);
        }
    };

    // options.keepStatus: QS/ADMIN sửa trực tiếp → giữ nguyên trạng thái & người lập (created_by không bị ghi đè)
    const handleUpdateDNTT = async (id, data, options = {}) => {
        const keepStatus = !!options.keepStatus;
        setIsLoading(true);
        try {
            const { error } = await supabase.from('approval_requests').update(
                keepStatus ? { ...data } : { ...data, status: STATUSES.WAITING_QS }
            ).eq('id', id);
            if (error) throw error;
            if (!keepStatus && isFieldDnttCreatorRole(currentUser?.role)) {
                await createNotifications({
                    recipients: getCostAccountingRecipients(),
                    title: 'ĐNTT được cập nhật',
                    message: `${currentUser?.name || currentUser?.username} vừa cập nhật ${data.doc_type} cho công trình ${data.project_name} - ${data.recipient || 'chưa có đối tượng'} (${formatCurrency(data.total_amount || 0)}).`,
                    type: 'dntt_updated',
                    sourceTable: 'approval_requests',
                    sourceId: id,
                    projectName: data.project_name
                });
            }
            showToast(keepStatus ? 'Đã lưu thay đổi!' : 'Đã cập nhật và gửi lại!');
            logActivity('Cập nhật', 'Đề nghị thanh toán', `${keepStatus ? 'Sửa trực tiếp' : 'Cập nhật'} yêu cầu: ${data.doc_type} - ${data.recipient}`, data.project_name);
            await fetchData();
        } catch (error) {
            showToast('Lỗi khi cập nhật yêu cầu!', 'error');
        } finally {
            setIsLoading(false);
        }
    };

    const handleDeleteApproval = async (id) => {
        const isAuthorizer = role === 'ADMIN';
        const appReq = dnttList.find(a => a.id === id);
        const isMaterial = appReq?.doc_type === 'Đơn Vật Tư';
        const typeLabel = isMaterial ? 'đơn đặt hàng vật tư' : 'phiếu DNTT';
        const typeLabelCap = isMaterial ? 'Đơn đặt hàng vật tư' : 'Phiếu DNTT';

        if (!isAuthorizer) {
            const amount = appReq ? (appReq.total_amount || 0) : 0;
            const recordName = `${typeLabelCap} số ${appReq?.code || ''} công trình ${appReq?.project_name || ''} (${formatCurrency(amount)} VNĐ)`;
            
            setConfirmModal({
                isOpen: true,
                title: `Đề nghị xóa ${typeLabel}`,
                message: `Gửi đề nghị admin/QS trưởng xóa ${typeLabel} ${appReq?.code || ''} của công trình ${appReq?.project_name || ''} với số tiền ${formatCurrency(amount)} VNĐ.`,
                type: 'info',
                requireReason: true,
                reasonLabel: 'Lý do đề nghị xóa',
                reasonPlaceholder: 'Ví dụ: Nhập sai số tiền, trùng phiếu, thay đổi thông tin...',
                confirmText: 'Gửi đề nghị',
                onConfirm: async (reason) => {
                    setConfirmModal({ isOpen: false, message: '', onConfirm: null });
                    if (!reason || !reason.trim()) {
                        showToast('Vui lòng nhập lý do!', 'error');
                        return;
                    }
                    setIsLoading(true);
                    try {
                        const { error } = await supabase.from('delete_requests').insert([{
                            original_table: 'approval_requests',
                            record_id: id,
                            record_name: recordName,
                            requested_by: currentUser?.username || 'unknown',
                            reason: reason.trim(),
                            status: 'pending'
                        }]);
                        if (error) throw error;
                        showToast(`Đã gửi đề nghị xóa ${typeLabel}!`);
                        fetchData();
                    } catch (err) {
                        showToast('Lỗi khi gửi đề nghị xóa!', 'error');
                    } finally {
                        setIsLoading(false);
                    }
                }
            });
            return;
        }

        setConfirmModal({
            isOpen: true,
            message: `Bạn có chắc chắn muốn chuyển ${typeLabel} này và toàn bộ dữ liệu (giao dịch, đơn hàng) liên quan vào thùng rác?`,
            onConfirm: async () => {
                setConfirmModal({ isOpen: false, message: '', onConfirm: null });
                setIsLoading(true);
                try {
                    // 1. Xóa các giao dịch liên quan trong bảng transactions
                    await moveToTrash('transactions', 'note', `%[ID:${id}]%`, true);
                    const { error: transError } = await supabase.from('transactions').delete().ilike('note', `%[ID:${id}]%`);
                    if (transError) throw transError;

                    // 2. Xóa đơn đặt hàng vật tư liên quan (đồng bộ)
                    const dntt = dnttList.find(d => d.id === id);
                    if (dntt && dntt.doc_type === 'Đơn Vật Tư') {
                        try {
                            const r = JSON.parse(dntt.reason);
                            if (r.date && r.project) {
                                // TODO: Trashing material_orders might require complex query, skipped or simplify by not intercepting this specific nested delete.
                                // Actually, I can intercept with 3 conditions? We don't have multiple conditions in moveToTrash. Let's just delete it directly or leave it hard deleted, as it's just a generated order representation.
                                const { data: moData } = await supabase.from('material_orders')
                                    .select('id, company, recipient, order_phase')
                                    .eq('project_name', r.project)
                                    .eq('order_date', r.date);
                                    
                                if (moData && moData.length > 0) {
                                    for (const m of moData) {
                                        const matchRecipient = m.company === r.recipient || m.recipient === r.recipient || m.company === dntt.recipient || m.recipient === dntt.recipient;
                                        const matchPhase = r.orderPhase ? m.order_phase === r.orderPhase : true;
                                        if (matchRecipient && matchPhase) {
                                            await moveToTrash('material_orders', 'id', m.id);
                                            await supabase.from('material_orders').delete().eq('id', m.id);
                                        }
                                    }
                                }
                            }
                        } catch(e) {}
                    }

                    // 3. Xóa phiếu phê duyệt
                    await moveToTrash('approval_requests', 'id', id);
                    const { error: appError } = await supabase.from('approval_requests').delete().eq('id', id);
                    if (appError) throw appError;

                    showToast(`Đã chuyển ${typeLabel} vào thùng rác!`);
                    logActivity('Xóa', typeLabelCap, `Xóa ${typeLabel} và dữ liệu đồng bộ (ID: ${id})`);
                    fetchData();
                } catch (error) {
                    console.error(error);
                    showToast('Lỗi khi xóa dữ liệu!', 'error');
                } finally {
                    setIsLoading(false);
                }
            }
        });
    };

    const handleUpdateApprovalStatus = async (id, newStatus, extraData = {}) => {
        setIsLoading(true);
        try {
            // 1. Cập nhật optimistic ngay lập tức trên frontend để giao diện không bị giật, không mất nội dung/reason
            setDnttList(prev => prev.map(item => {
                if (item.id !== id) return item;
                return {
                    ...item,
                    status: newStatus,
                    ...extraData,
                    reason: extraData.reason !== undefined ? extraData.reason : item.reason
                };
            }));

            let requestDetails = dnttList.find(d => d.id === id);
            if (!requestDetails && newStatus === STATUSES.REJECTED) {
                const { data, error: fetchErr } = await supabase
                    .from('approval_requests')
                    .select('created_by, doc_type, project_name, recipient, total_amount')
                    .eq('id', id)
                    .single();
                if (!fetchErr) {
                    requestDetails = data;
                }
            }

            const { error } = await supabase.from('approval_requests').update({ status: newStatus, ...extraData }).eq('id', id);
            if (error) throw error;
            showToast('Đã cập nhật trạng thái!');
            logActivity('Duyệt', 'Đề nghị thanh toán', `Cập nhật trạng thái phiếu (ID: ${id}) thành: ${newStatus}`);

            if (newStatus === STATUSES.REJECTED && requestDetails && requestDetails.created_by) {
                await createNotifications({
                    recipients: [{ username: requestDetails.created_by }],
                    title: 'Đề nghị thanh toán bị từ chối',
                    message: `${currentUser?.name || currentUser?.username} đã từ chối ${requestDetails.doc_type || 'Đề nghị thanh toán'} cho công trình ${requestDetails.project_name || ''} - ${requestDetails.recipient || 'chưa có đối tượng'} (${formatCurrency(requestDetails.total_amount || 0)}).`,
                    type: 'dntt_rejected',
                    sourceTable: 'approval_requests',
                    sourceId: id,
                    projectName: requestDetails.project_name
                });
            }

            // KHÔNG gọi fetchData() toàn bộ bảng ở đây để tiết kiệm tối đa băng thông (egress) gói Free của Supabase
        } catch (error) {
            console.error('Error updating approval status:', error);
            showToast('Lỗi khi cập nhật!', 'error');
            // Nếu có lỗi, đồng bộ lại danh sách
            loadedDataSourcesRef.current.delete('đề nghị thanh toán');
            fetchApprovalRequestsData();
        } finally {
            setIsLoading(false);
        }
    };

    const handleAccountDNTT = async (id, distribution) => {
        setIsLoading(true);
        let previousStatus = null;
        let claimedAccounting = false;
        try {
            // Chiếm quyền hạch toán trước (chỉ 1 người đổi được sang ACCOUNTED) để không ghi trùng giao dịch
            previousStatus = dnttList.find(item => item.id === id)?.status || null;
            const { data: claimed, error: claimError } = await supabase
                .from('approval_requests')
                .update({ status: STATUSES.ACCOUNTED })
                .eq('id', id)
                .neq('status', STATUSES.ACCOUNTED)
                .select('id');
            if (claimError) throw claimError;
            if (!claimed || claimed.length === 0) {
                showToast('Phiếu này vừa được người khác hạch toán, không ghi trùng!', 'error');
                loadedDataSourcesRef.current.delete('đề nghị thanh toán');
                fetchApprovalRequestsData();
                return;
            }
            claimedAccounting = true;

            if (distribution && distribution.length > 0) {
                // 1. Chèn các dòng giao dịch vào transactions, đính kèm ID phiếu vào note để liên kết
                const transactionRows = distribution.map(({ material_invoice_files, invoiceFiles, ...d }) => ({
                    ...d,
                    note: `[ID:${id}] ${d.note}`,
                    accounting_date: d.accounting_date || d.accountingDate || new Date().toISOString().split('T')[0],
                    created_by: currentUser.username
                }));
                const { error: transError } = await supabase.from('transactions').insert(transactionRows);
                if (transError) throw transError;

                await syncMaterialOrderInvoicesFromDntt(id, distribution);
            }

            // 2. Cập nhật optimistic trạng thái DNTT sang ACCOUNTED trên state
            setDnttList(prev => prev.map(item => item.id === id ? { ...item, status: STATUSES.ACCOUNTED } : item));

            const { error: statusError } = await supabase.from('approval_requests').update({ 
                status: STATUSES.ACCOUNTED
            }).eq('id', id);
            
            if (statusError) throw statusError;
            logActivity('Hạch toán', 'Đề nghị thanh toán', `Hạch toán phiếu (ID: ${id})${distribution && distribution[0]?.recipient ? ` (Người nhận: ${distribution[0].recipient})` : ''}`);
            showToast('Đã hoàn tất phân bổ & hạch toán phiếu!');
        } catch (error) {
            console.error('HANDLE ACCOUNT DNTT ERROR', JSON.stringify(error));
            // Hạch toán lỗi → trả phiếu về trạng thái cũ để thử lại
            if (claimedAccounting && previousStatus) {
                await supabase.from('approval_requests').update({ status: previousStatus }).eq('id', id);
                setDnttList(prev => prev.map(item => item.id === id ? { ...item, status: previousStatus } : item));
            }
            showToast('Lỗi khi hạch toán!', 'error');
        } finally {
            setIsLoading(false);
        }
    };

    const handleCreateAccountingRequest = async (dnttPayload) => {
        setIsLoading(true);
        try {
            const { data: createdRequest, error } = await supabase.from('approval_requests').insert([{
                ...dnttPayload,
                created_by: currentUser.username
            }]).select('id').single();
            if (error) throw error;
            if (isFieldDnttCreatorRole(currentUser?.role)) {
                await createNotifications({
                    recipients: getCostAccountingRecipients(),
                    title: 'ĐNTT vật tư mới từ công trình',
                    message: `${currentUser?.name || currentUser?.username} vừa chuyển ${dnttPayload.doc_type} sang kế toán cho công trình ${dnttPayload.project_name} - ${dnttPayload.recipient || 'chưa có đối tượng'} (${formatCurrency(dnttPayload.total_amount || 0)}).`,
                    type: 'dntt_created',
                    sourceTable: 'approval_requests',
                    sourceId: createdRequest?.id,
                    projectName: dnttPayload.project_name
                });
            }
            showToast('Đơn đặt hàng đã được chuyển sang kế toán hạch toán!');
            logActivity('Thêm', 'Đề nghị thanh toán', `Chuyển đơn đặt hàng sang kế toán: ${dnttPayload.doc_type}`, dnttPayload.project_name);
            fetchData();
        } catch (error) {
            console.error('Error creating accounting request:', error);
            showToast('Lỗi khi chuyển tiếp kế toán!', 'error');
        } finally {
            setIsLoading(false);
        }
    };

    const handleUpdateAccountingRequest = async (orderId, dnttPayload) => {
        setIsLoading(true);
        try {
            // Find existing request
            const { data: existing } = await supabase.from('approval_requests')
                .select('*')
                .eq('project_name', dnttPayload.project_name)
                .eq('recipient', dnttPayload.recipient)
                .eq('doc_type', 'Đơn Vật Tư');

            let targetId = null;
            if (existing && existing.length > 0) {
                // Try to find the one matching orderId in reason
                const match = existing.find(e => {
                    try {
                        const parsed = JSON.parse(e.reason);
                        return parsed.material_order_id === orderId || parsed.orderPhase === JSON.parse(dnttPayload.reason).orderPhase;
                    } catch(err) {
                        return false;
                    }
                });
                if (match) targetId = match.id;
            }

            if (targetId) {
                const { error } = await supabase.from('approval_requests').update({
                    ...dnttPayload,
                    status: 'Waiting QS', // Reset status when edited
                    created_by: currentUser.username
                }).eq('id', targetId);
                if (error) throw error;
                if (isFieldDnttCreatorRole(currentUser?.role)) {
                    await createNotifications({
                        recipients: getCostAccountingRecipients(),
                        title: 'ĐNTT vật tư được cập nhật',
                        message: `${currentUser?.name || currentUser?.username} vừa cập nhật ${dnttPayload.doc_type} cho công trình ${dnttPayload.project_name} - ${dnttPayload.recipient || 'chưa có đối tượng'} (${formatCurrency(dnttPayload.total_amount || 0)}).`,
                        type: 'dntt_updated',
                        sourceTable: 'approval_requests',
                        sourceId: targetId,
                        projectName: dnttPayload.project_name
                    });
                }
                showToast('Đã cập nhật lại yêu cầu phê duyệt!');
                logActivity('Sửa', 'Đề nghị thanh toán', `Sửa đơn đặt hàng vật tư: ${dnttPayload.doc_type}`, dnttPayload.project_name);
            } else {
                // If not found, create new
                const { data: createdRequest, error } = await supabase.from('approval_requests').insert([{
                    ...dnttPayload,
                    created_by: currentUser.username
                }]).select('id').single();
                if (error) throw error;
                if (isFieldDnttCreatorRole(currentUser?.role)) {
                    await createNotifications({
                        recipients: getCostAccountingRecipients(),
                        title: 'ĐNTT vật tư mới từ công trình',
                        message: `${currentUser?.name || currentUser?.username} vừa chuyển ${dnttPayload.doc_type} sang kế toán cho công trình ${dnttPayload.project_name} - ${dnttPayload.recipient || 'chưa có đối tượng'} (${formatCurrency(dnttPayload.total_amount || 0)}).`,
                        type: 'dntt_created',
                        sourceTable: 'approval_requests',
                        sourceId: createdRequest?.id,
                        projectName: dnttPayload.project_name
                    });
                }
                showToast('Đơn đặt hàng đã được chuyển sang kế toán hạch toán!');
                logActivity('Thêm', 'Đề nghị thanh toán', `Chuyển đơn đặt hàng sang kế toán: ${dnttPayload.doc_type}`, dnttPayload.project_name);
            }
            fetchData();
        } catch (error) {
            console.error('Error updating accounting request:', error);
            showToast('Lỗi khi cập nhật yêu cầu phê duyệt!', 'error');
        } finally {
            setIsLoading(false);
        }
    };

    const isDebtDone = (status) => status === 'ĐÃ XONG';

    const isInformationalDebtNote = (note = '') => {
        const value = String(note || '');
        return value.includes('[INFO_ONLY]')
            || /\[CP:[^\]]+\]/.test(value)
            || /\[(6413|6418)\/(131|331)\]/.test(value)
            || value.includes('Thanh toán chi phí -')
            || value.includes('Thu lại (Hồ sơ)')
            || value.includes('Thu lại (Bảo hiểm)');
    };

    const buildDebtSettlementTransaction = (debtObj, correspondingAccount = '') => {
        const note = debtObj.note || '';
        const isSpecialReceivableRecovery = debtObj.debt_type === 'CẦN THU' && /\[(6413|6418)\/131\]/.test(note);
        const isHoSoRecovery = !isSpecialReceivableRecovery && (note.includes('Thu lại (Hồ sơ)') || note.includes('6413'));
        const sourceCodeFromMarker = note.match(/\[CP:([^\]]+)\]/)?.[1] || note.match(/\[(6413|6418)\/131\]/)?.[1] || (isHoSoRecovery ? '6413' : (note.includes('[VẬT TƯ]') ? '621' : ''));
        const sourceExpenseCode = ['621', '6413', '6418'].includes(sourceCodeFromMarker) ? sourceCodeFromMarker : '';
        const preTaxFromMarker = Number(note.match(/\[PRETAX:([^\]]+)\]/)?.[1] || 0);
        const settlementAmount = sourceExpenseCode && preTaxFromMarker > 0 ? preTaxFromMarker : debtObj.amount;
        const resolvedCode = sourceExpenseCode
            ? '622'
            : (debtObj.debt_type === 'CẦN THU' ? '511' : (note.includes('[VẬT TƯ]') ? '621' : '622'));
        const resolvedCorresponding = correspondingAccount || (sourceExpenseCode || '1121');

        return {
            project_name: debtObj.project_name,
            code: resolvedCode,
            credit: debtObj.debt_type === 'CẦN THU' ? settlementAmount : 0,
            debit: debtObj.debt_type === 'CẦN TRẢ' ? settlementAmount : 0,
            note: `[THANH TOÁN CÔNG NỢ] ${note}`,
            recipient: debtObj.partner_name,
            corresponding_account: resolvedCorresponding,
            accounting_date: new Date().toISOString().split('T')[0],
            created_by: currentUser?.username || 'System'
        };
    };

    const handleAddDebt = async (debtPayload) => {
        setIsLoading(true);
        try {
            const payloadArray = Array.isArray(debtPayload) ? debtPayload : [debtPayload];
            
            for (const p of payloadArray) {
                if (p.id) {
                    const { error } = await supabase.from('partner_debts').update({
                        project_name: p.project_name,
                        partner_name: p.partner_name,
                        debt_type: p.debt_type,
                        amount: p.amount,
                        note: p.note
                    }).eq('id', p.id);
                    if (error) throw error;
                    logActivity('Cập nhật', 'Công nợ', `Cập nhật công nợ ID ${p.id}`, p.project_name);
                } else {
                    const { data: newDebt, error } = await supabase.from('partner_debts').insert([{
                        project_name: p.project_name,
                        partner_name: p.partner_name,
                        debt_type: p.debt_type,
                        amount: p.amount,
                        note: p.note,
                        status: p.status || 'CHƯA XONG',
                        created_by: currentUser.username
                    }]).select().single();
                    if (error) throw error;
                    logActivity('Thêm', 'Công nợ', `Tạo mới công nợ`, p.project_name);

                    if (newDebt && isDebtDone(newDebt.status) && !isInformationalDebtNote(newDebt.note)) {
                        const transData = buildDebtSettlementTransaction(newDebt);
                        const { error: transError } = await supabase.from('transactions').insert([transData]);
                        if (transError) throw transError;
                    }

                    const shouldCreateDnttForDebt = newDebt
                        && newDebt.debt_type === 'CẦN TRẢ'
                        && !isInformationalDebtNote(newDebt.note)
                        && !p.skip_auto_dntt
                        && !['621', '623', '6413', '6418'].includes(String(p.source_code || ''));

                    if (shouldCreateDnttForDebt) {
                        const dnttPayload = {
                            doc_type: 'Đề nghị thanh toán',
                            project_name: newDebt.project_name,
                            recipient: newDebt.partner_name,
                            total_amount: newDebt.amount,
                            reason: `[THANH TOÁN CÔNG NỢ] ${newDebt.note || ''}`,
                            status: 'WAITING',
                            created_by: currentUser.username
                        };
                        const { error: dnttErr } = await supabase.from('approval_requests').insert([dnttPayload]);
                        if (dnttErr) console.error('Failed to create DNTT for debt:', dnttErr);
                    }
                }
            }

            showToast('Đã lưu công nợ!');
            fetchData();
        } catch (error) {
            console.error('Error adding debt:', error.message || error);
            showToast('Lỗi khi lưu công nợ: ' + (error.message || JSON.stringify(error)), 'error');
        } finally {
            setIsLoading(false);
        }
    };

    const handleUpdateDebtStatus = async (debtOrId, newStatus, correspondingAccount = '') => {
        setIsLoading(true);
        try {
            const id = typeof debtOrId === 'object' ? debtOrId.id : debtOrId;
            const debtObj = typeof debtOrId === 'object' ? debtOrId : debts.find(d => d.id === id);

            if (isDebtDone(newStatus) && !isDebtDone(debtObj.status) && !isInformationalDebtNote(debtObj?.note)) {
                // Chiếm quyền duyệt trước (so sánh-và-đổi trạng thái trên DB) để 2 người duyệt cùng lúc
                // không tạo 2 bút toán: chỉ người đổi được trạng thái mới được ghi giao dịch.
                const { data: claimed, error: claimError } = await supabase
                    .from('partner_debts')
                    .update({ status: newStatus })
                    .eq('id', id)
                    .neq('status', newStatus)
                    .select('id');
                if (claimError) throw claimError;
                if (!claimed || claimed.length === 0) {
                    showToast('Công nợ này vừa được người khác duyệt xong, không ghi trùng!', 'error');
                    fetchData();
                    return;
                }
                try {
                    const transData = buildDebtSettlementTransaction(debtObj, correspondingAccount);
                    const { error: transError } = await supabase.from('transactions').insert([transData]);
                    if (transError) throw transError;
                } catch (transErr) {
                    // Ghi giao dịch lỗi → trả công nợ về trạng thái cũ để có thể duyệt lại
                    await supabase.from('partner_debts').update({ status: debtObj.status }).eq('id', id);
                    throw transErr;
                }
            } else {
                const { error } = await supabase.from('partner_debts').update({ status: newStatus }).eq('id', id);
                if (error) throw error;
            }
            logActivity('Cập nhật', 'Công nợ', `Đổi trạng thái công nợ (ID: ${id}) thành: ${newStatus}`);

            showToast(`Đã cập nhật trạng thái thành ${newStatus}!`);
            fetchData();
        } catch (error) {
            showToast('Lỗi khi cập nhật công nợ!', 'error');
        } finally {
            setIsLoading(false);
        }
    };

    const handleDeleteDebt = async (id) => {
        const isAuthorizer = role === 'ADMIN';
        if (!isAuthorizer) {
            const debt = partnerDebts.find(d => d.id === id);
            const amount = debt ? (debt.amount || 0) : 0;
            const recordName = `Công nợ NCC ${debt?.partner_name || ''} công trình ${debt?.project_name || ''} (${formatCurrency(amount)} VNĐ)`;
            
            setConfirmModal({
                isOpen: true,
                title: 'Đề nghị xóa công nợ',
                message: `Gửi đề nghị admin/QS trưởng xóa công nợ NCC ${debt?.partner_name || ''} công trình ${debt?.project_name || ''} (${formatCurrency(amount)} VNĐ).`,
                type: 'info',
                requireReason: true,
                reasonLabel: 'Lý do đề nghị xóa',
                reasonPlaceholder: 'Ví dụ: Nhập sai số tiền công nợ, đổi nhà cung cấp...',
                confirmText: 'Gửi đề nghị',
                onConfirm: async (reason) => {
                    setConfirmModal({ isOpen: false, message: '', onConfirm: null });
                    if (!reason || !reason.trim()) {
                        showToast('Vui lòng nhập lý do!', 'error');
                        return;
                    }
                    setIsLoading(true);
                    try {
                        const { error } = await supabase.from('delete_requests').insert([{
                            original_table: 'partner_debts',
                            record_id: id,
                            record_name: recordName,
                            requested_by: currentUser?.username || 'unknown',
                            reason: reason.trim(),
                            status: 'pending'
                        }]);
                        if (error) throw error;
                        showToast('Đã gửi đề nghị xóa công nợ!');
                        fetchData();
                    } catch (err) {
                        showToast('Lỗi khi gửi đề nghị xóa!', 'error');
                    } finally {
                        setIsLoading(false);
                    }
                }
            });
            return;
        }

        setIsLoading(true);
        try {
            await moveToTrash('partner_debts', 'id', id);
            const { error } = await supabase.from('partner_debts').delete().eq('id', id);
            if (error) throw error;
            showToast('Đã chuyển công nợ vào thùng rác!');
            fetchData();
        } catch (error) {
            showToast('Lỗi khi xóa công nợ!', 'error');
        } finally {
            setIsLoading(false);
        }
    };

    const handleApproveDeleteRequest = async (request) => {
        setIsLoading(true);
        try {
            // Special cascading for approval_requests
            if (request.original_table === 'approval_requests') {
                // 1. Move related transactions and delete them
                await moveToTrash('transactions', 'note', `%[ID:${request.record_id}]%`, true);
                await supabase.from('transactions').delete().ilike('note', `%[ID:${request.record_id}]%`);
                
                // 2. Move related material orders and delete them
                const { data: dntt } = await supabase.from('approval_requests').select('*').eq('id', request.record_id).single();
                if (dntt && dntt.note) {
                    try {
                        const parsed = JSON.parse(dntt.note);
                        if (parsed && parsed.materials) {
                            for (const r of parsed.materials) {
                                const { data: moData } = await supabase
                                    .from('material_orders')
                                    .select('*')
                                    .eq('project_name', r.project)
                                    .eq('order_date', r.date);
                                if (moData && moData.length > 0) {
                                    for (const m of moData) {
                                        const matchRecipient = m.company === r.recipient || m.recipient === r.recipient || m.company === dntt.recipient || m.recipient === dntt.recipient;
                                        const matchPhase = r.orderPhase ? m.order_phase === r.orderPhase : true;
                                        if (matchRecipient && matchPhase) {
                                            await moveToTrash('material_orders', 'id', m.id);
                                            await supabase.from('material_orders').delete().eq('id', m.id);
                                        }
                                    }
                                }
                            }
                        }
                    } catch(e) {}
                }
            }

            // If it is a transaction deletion request, fetch it and adjust salary history cash
            if (request.original_table === 'transactions') {
                try {
                    const { data: txData } = await supabase.from('transactions').select('*').eq('id', request.record_id).single();
                    if (txData) {
                        await adjustSalaryHistoryCashOnDelete(txData);
                    }
                } catch (e) {
                    console.error('Error fetching/adjusting transaction on delete approval:', e);
                }
            }

            // Normal flow: Move the record to trash
            await moveToTrash(request.original_table, 'id', request.record_id);

            // Delete the record from the original table
            const { error: deleteError } = await supabase
                .from(request.original_table)
                .delete()
                .eq('id', request.record_id);
            if (deleteError) throw deleteError;

            // Delete the request from delete_requests table
            const { error: reqError } = await supabase
                .from('delete_requests')
                .delete()
                .eq('id', request.id);
            if (reqError) throw reqError;

            // Update notifications related to this delete request to show it has been approved
            try {
                const approverLabel = `${currentUser?.role || 'Admin'} ${currentUser?.name || currentUser?.username}`;
                const resolvedMessage = `${approverLabel} đã phê duyệt yêu cầu xóa: ${request.record_name || 'dữ liệu'}.`;
                
                await supabase
                    .from('notifications')
                    .update({ 
                        title: 'Đề nghị xóa dữ liệu (Đã duyệt)', 
                        message: resolvedMessage, 
                        type: 'delete_request_approved',
                        is_read: true,
                        recipient_deleted: true
                    })
                    .eq('source_table', 'delete_requests')
                    .eq('source_id', request.id);

                await supabase
                    .from('notifications')
                    .update({ 
                        title: 'Đề nghị xóa dữ liệu (Đã duyệt)', 
                        message: resolvedMessage, 
                        type: 'delete_request_approved',
                        is_read: true,
                        recipient_deleted: true
                    })
                    .eq('source_table', request.original_table)
                    .eq('source_id', request.record_id);
            } catch(e) {
                console.warn('Failed to update deletion notifications:', e);
            }

            await notifyDeleteRequestRequester(request, 'approved', request.record_name);

            showToast('Đã phê duyệt xóa dữ liệu!');
            fetchData();
        } catch (err) {
            console.error('Error approving delete request:', err);
            showToast('Lỗi khi phê duyệt xóa!', 'error');
        } finally {
            setIsLoading(false);
        }
    };

    const handleRejectDeleteRequest = async (request) => {
        setIsLoading(true);
        try {
            // Delete the request from delete_requests table (so it goes back to normal)
            const { error: reqError } = await supabase
                .from('delete_requests')
                .delete()
                .eq('id', request.id);
            if (reqError) throw reqError;

            // Update notifications related to this delete request to show it has been rejected
            try {
                const rejecterLabel = `${currentUser?.role || 'Admin'} ${currentUser?.name || currentUser?.username}`;
                const resolvedMessage = `${rejecterLabel} đã từ chối yêu cầu xóa: ${request.record_name || 'dữ liệu'}.`;
                
                await supabase
                    .from('notifications')
                    .update({ 
                        title: 'Đề nghị xóa dữ liệu (Từ chối)', 
                        message: resolvedMessage, 
                        type: 'delete_request_rejected',
                        is_read: true,
                        recipient_deleted: true
                    })
                    .eq('source_table', 'delete_requests')
                    .eq('source_id', request.id);

                await supabase
                    .from('notifications')
                    .update({ 
                        title: 'Đề nghị xóa dữ liệu (Từ chối)', 
                        message: resolvedMessage, 
                        type: 'delete_request_rejected',
                        is_read: true,
                        recipient_deleted: true
                    })
                    .eq('source_table', request.original_table)
                    .eq('source_id', request.record_id);
            } catch(e) {
                console.warn('Failed to update deletion notifications:', e);
            }

            await notifyDeleteRequestRequester(request, 'rejected', request.record_name);

            showToast('Đã từ chối đề nghị xóa!');
            fetchData();
        } catch (err) {
            console.error('Error rejecting delete request:', err);
            showToast('Lỗi khi từ chối đề nghị xóa!', 'error');
        } finally {
            setIsLoading(false);
        }
    };

    const handleExportBackup = () => {
        const fileName = `Backup_ToanBoDuLieu_${new Date().toISOString().split('T')[0]}`;
        const getAccountCodeOnly = (value = '') => String(value || '').split('-')[0].trim();
        
        let rowsHtml = '';
        const sortedTrans = [...transactions].sort((a, b) => new Date(a.accounting_date) - new Date(b.accounting_date));
        
        sortedTrans.forEach((t, i) => {
            const dateObj = new Date(t.accounting_date);
            const formattedDate = !isNaN(dateObj.getTime()) ? `${dateObj.getDate().toString().padStart(2, '0')}/${(dateObj.getMonth() + 1).toString().padStart(2, '0')}/${dateObj.getFullYear()}` : t.accounting_date;
            
            rowsHtml += `
                <tr>
                    <td style="border: 1px solid #000; text-align: center; vertical-align: middle; font-family: 'Times New Roman'; font-size: 11pt;">${i + 1}</td>
                    <td style="border: 1px solid #000; text-align: center; vertical-align: middle; font-family: 'Times New Roman'; font-size: 11pt;">${formattedDate}</td>
                    <td style="border: 1px solid #000; vertical-align: middle; font-family: 'Times New Roman'; font-size: 11pt;">${t.project_name || ''}</td>
                    <td style="border: 1px solid #000; text-align: center; vertical-align: middle; font-family: 'Times New Roman'; font-size: 11pt;">${getAccountCodeOnly(t.code) || ''}</td>
                    <td style="border: 1px solid #000; text-align: center; vertical-align: middle; font-family: 'Times New Roman'; font-size: 11pt;">${getAccountCodeOnly(t.corresponding_account) || ''}</td>
                    <td style="border: 1px solid #000; text-align: right; vertical-align: middle; font-family: 'Times New Roman'; font-size: 11pt;">${t.debit > 0 ? Number(t.debit).toLocaleString('en-US') : ''}</td>
                    <td style="border: 1px solid #000; text-align: right; vertical-align: middle; font-family: 'Times New Roman'; font-size: 11pt;">${t.credit > 0 ? Number(t.credit).toLocaleString('en-US') : ''}</td>
                    <td style="border: 1px solid #000; vertical-align: middle; font-family: 'Times New Roman'; font-size: 11pt;">${t.recipient || ''}</td>
                    <td style="border: 1px solid #000; vertical-align: middle; font-family: 'Times New Roman'; font-size: 11pt;">${t.note || ''}</td>
                </tr>
            `;
        });

        const html = `
            <html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:x="urn:schemas-microsoft-com:office:excel" xmlns="http://www.w3.org/TR/REC-html40">
            <head><meta charset="utf-8"></head>
            <body>
                <table style="border-collapse: collapse; font-family: 'Times New Roman';">
                    <tr><th colspan="9" style="font-size: 16pt; font-weight: bold; text-align: center; height: 40px; vertical-align: middle;">BACKUP GIAO DỊCH TOÀN BỘ CÔNG TRÌNH</th></tr>
                    <tr style="background-color: #e6e6e6; height: 30px;">
                        <th style="border: 1px solid #000; width: 50px;">STT</th>
                        <th style="border: 1px solid #000; width: 100px;">Ngày HT</th>
                        <th style="border: 1px solid #000; width: 150px;">Công trình</th>
                        <th style="border: 1px solid #000; width: 80px;">Tài khoản</th>
                        <th style="border: 1px solid #000; width: 80px;">TK đối ứng</th>
                        <th style="border: 1px solid #000; width: 120px;">Phát sinh Nợ</th>
                        <th style="border: 1px solid #000; width: 120px;">Phát sinh Có</th>
                        <th style="border: 1px solid #000; width: 200px;">Đối tượng</th>
                        <th style="border: 1px solid #000; width: 250px;">Diễn giải</th>
                    </tr>
                    ${rowsHtml}
                </table>
            </body>
            </html>
        `;

        const blob = new Blob([html], { type: 'application/vnd.ms-excel;charset=utf-8' });
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.download = fileName + '.xls';
        link.href = url;
        link.click();
        URL.revokeObjectURL(url);
        showToast('Đã xuất file Backup thành công!');
    };

    const role = currentUser?.role?.toUpperCase();
    const isKeToanThue = role === 'KẾ TOÁN THUẾ';
    const canManageUsers = ['ADMIN', 'GIÁM ĐỐC', 'PHÓ GIÁM ĐỐC', 'PHÓ GĐ'].includes(role);
    const canManageSystem = canManageUsers || ['KẾ TOÁN', 'KẾ TOÁN THUẾ', 'KẾ TOÁN TỔNG HỢP', 'KẾ TOÁN VẬT TƯ', 'KẾ TOÁN CHI PHÍ', 'QS', 'QS TRƯỞNG'].includes(role);
    const canViewApprovals = canManageSystem || role === 'THƯ KÝ';
    const canInputData = canManageSystem || role === 'THƯ KÝ';
    const canViewDashboard = ['ADMIN', 'GIÁM ĐỐC', 'PHÓ GIÁM ĐỐC', 'PHÓ GĐ', 'KẾ TOÁN', 'KẾ TOÁN THUẾ', 'KẾ TOÁN TỔNG HỢP', 'KẾ TOÁN VẬT TƯ', 'KẾ TOÁN CHI PHÍ', 'QS', 'QS TRƯỞNG', 'THƯ KÝ'].includes(role);
    const canViewReports = currentUser?.canViewFinance !== false;
    const canCreateDNTT = true;

    const assignedProjectNames = useMemo(() => {
        if (!currentUser) return [];
        if (['ADMIN', 'GIÁM ĐỐC', 'PHÓ GIÁM ĐỐC', 'PHÓ GĐ', 'KẾ TOÁN', 'KẾ TOÁN THUẾ', 'KẾ TOÁN TỔNG HỢP', 'KẾ TOÁN VẬT TƯ', 'KẾ TOÁN CHI PHÍ', 'QS', 'QS TRƯỞNG', 'THƯ KÝ'].includes(role)) {
            return projects.map(p => p.name);
        }
        if (role === 'TESTER') {
            return projects.filter(p => p.name.toLowerCase().includes('test')).map(p => p.name);
        }
        return projects.filter(p => {
            const details = projectDetails[p.name] || {};
            const chtName = details.chtName || '';
            if (chtName && currentUser.name) {
                const normCht = chtName.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();
                const normUser = currentUser.name.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();
                if (normCht.includes(normUser) || normUser.includes(normCht)) return true;
            }
            if (chtName && currentUser.username) {
                if (chtName.toLowerCase().includes(currentUser.username.toLowerCase())) return true;
            }
            return false;
        }).map(p => p.name);
    }, [currentUser, projects, projectDetails, role]);

    const allowedProjects = useMemo(() => projects.filter(p => assignedProjectNames.includes(p.name)), [projects, assignedProjectNames]);
    const allowedTransactions = useMemo(() => transactions.filter(t => assignedProjectNames.includes(t.project_name) && !['EXPECTED_COST'].includes(t.code)), [transactions, assignedProjectNames]);
    const allowedDetailedTransactions = useMemo(() => {
        return transactions.filter(t => assignedProjectNames.includes(t.project_name) && !['EXPECTED_COST'].includes(t.code));
    }, [transactions, assignedProjectNames]);
    const expectedCosts = useMemo(() => transactions.filter(t => assignedProjectNames.includes(t.project_name) && t.code === 'EXPECTED_COST'), [transactions, assignedProjectNames]);
    const allowedIncomes = useMemo(() => incomes.filter(i => assignedProjectNames.includes(i.project_name)), [incomes, assignedProjectNames]);
    // Tính lại "Đã tạm ứng" mỗi khi dữ liệu thu hoặc danh sách công trình thay đổi
    useEffect(() => {
        setProjectDetails(prev => {
            let changed = false;
            const next = {};
            Object.keys(prev).forEach(name => {
                const d = prev[name];
                const actual = calcAdvanceTotal(incomes.filter(i => i.project_name === name));
                const adv = actual > 0 ? actual : (d.baseAdvance || 0);
                if (adv !== d.advanceValue) changed = true;
                next[name] = adv !== d.advanceValue ? { ...d, advanceValue: adv } : d;
            });
            return changed ? next : prev;
        });
    }, [incomes, projectDetails]);
    // Dữ liệu thu theo tháng cho Báo cáo lợi nhuận:
    // - invoiced: giá trị xuất hóa đơn trước thuế (Sản lượng đã lên), tháng theo Ngày HĐ
    // - received: tiền thực nhận (gồm cấn trừ), tháng theo Ngày TT
    const incomeMonthEntries = useMemo(() => {
        const entries = [];
        allowedIncomes.forEach(i => {
            const type = getIncomeType(i);
            if (type === 'INCOME_INVOICE') {
                const amount = Number(i.amount) || 0;
                if (amount) entries.push({ project: i.project_name, month: toMonthKey(getIncomeInvoiceDate(i) || i.date), invoiced: amount, received: 0 });
            } else {
                const received = getIncomeActualAmount(i);
                // Tiền về thực tế (không gồm khấu trừ vật tư) – dùng cho công trình tổng thầu mua hộ
                let cashReceived = 0;
                try { cashReceived = Number(JSON.parse(i.note || '{}').actual_received_amount) || 0; } catch (e) {}
                if (received) entries.push({ project: i.project_name, month: toMonthKey(i.date), invoiced: 0, received, cashReceived });
            }
        });
        return entries;
    }, [allowedIncomes]);
    const allowedDnttList = useMemo(() => dnttList.filter(d => assignedProjectNames.includes(d.project_name)), [dnttList, assignedProjectNames]);
    const allowedPartnerDebts = useMemo(() => partnerDebts.filter(d => assignedProjectNames.includes(d.project_name)), [partnerDebts, assignedProjectNames]);

    const allPhases = useMemo(() => Array.from(new Set(allowedIncomes.map(i => i.phase))).sort((a, b) => {
        const numA = parseInt(a.match(/\d+/) || [0], 10);
        const numB = parseInt(b.match(/\d+/) || [0], 10);
        return numA - numB;
    }), [allowedIncomes]);

    const dashboardData = useMemo(() => {
        const getActualReceived = (i) => {
            if (i.note) {
                try {
                    const parsed = JSON.parse(i.note);
                    if (parsed && typeof parsed === 'object') {
                        if (parsed.is_offset) return 0;
                        if ('actual_received_amount' in parsed) {
                            const val = Number(parsed.actual_received_amount) || 0;
                            if (val > 0) return val;
                        }
                    }
                } catch(e) {}
            }
            return i.post_tax_amount || i.amount || 0;
        };

        return allowedProjects.map(p => {
            const name = p.name;
            const details = projectDetails[name] || { contractValueAfterTax: 0 };
            const validExpenseCodes = EXPENSE_CATEGORIES.map(c => c.code);
            const exp = allowedTransactions.filter(t => t.project_name === name && validExpenseCodes.includes(t.code)).reduce((sum, t) => sum + (t.debit || 0) - (t.credit || 0), 0);
            const projIncomes = allowedIncomes.filter(i => i.project_name === name);
            const totalSanLuong = projIncomes.reduce((sum, i) => sum + (i.amount || 0), 0);
            const actInc = Math.round(totalSanLuong);
            const remainingCost = expectedCosts
                .filter(t => t.project_name === name)
                .reduce((sum, t) => sum + Math.abs((t.debit || 0) - (t.credit || 0)), 0);
            const advanceValue = details.advanceValue || 0;
            
            let calculatedDebtToCollect = 0;
            let totalPhaseReceived = 0;
            let totalUnreceivedPhase = 0;
            let actualAdvanceReceived = 0;
            
            const phaseData = {};
            allPhases.forEach(phase => {
                const phaseIncs = projIncomes.filter(i => i.phase === phase);
                
                // Bug 2 fix: actual_received_amount (HSTT) là giá trị duy nhất cho mỗi đợt,
                // lấy giá trị mới nhất (không cộng dồn)
                const invoiceRecords = phaseIncs.filter(i => getIncomeType(i) === 'INCOME_INVOICE');
                
                // Lấy giá trị HSTT duy nhất cho đợt này (từ bản ghi mới nhất có actual_received_amount)
                let phaseHstt = undefined;
                const sortedInvoices = [...invoiceRecords].sort((a, b) => new Date(b.date || 0) - new Date(a.date || 0));
                for (const inv of sortedInvoices) {
                    if (inv.note) {
                        try {
                            const parsed = JSON.parse(inv.note);
                            if (parsed && typeof parsed === 'object') {
                                if (parsed.is_offset) {
                                    phaseHstt = 0;
                                    break;
                                }
                                if ('actual_received_amount' in parsed) {
                                    // HSTT = 0 is intentional; do not use the post-tax invoice value.
                                    phaseHstt = Number(parsed.actual_received_amount) || 0;
                                    break; // Chỉ lấy giá trị mới nhất
                                }
                            }
                        } catch(e) {}
                    }
                }
                
                // pExpected = HSTT nếu có, nếu không dùng tổng post_tax_amount
                let pExpected = 0;
                if (phase === 'Tạm ứng' || phase?.toLowerCase() === 'tạm ứng') {
                    pExpected = Number(advanceValue) || 0;
                } else {
                    pExpected = phaseHstt !== undefined 
                        ? phaseHstt 
                        : 0;
                }

                const pActual = phaseIncs.filter(i => getIncomeType(i) === 'INCOME_REAL').reduce((sum, i) => {
                    let actual = 0;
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

                if (phase === 'Tạm ứng' || phase?.toLowerCase() === 'tạm ứng') {
                    actualAdvanceReceived += pActual;
                } else {
                    totalPhaseReceived += pActual;
                    if (pExpected > pActual) {
                        totalUnreceivedPhase += (pExpected - pActual);
                    }
                }

                calculatedDebtToCollect += (pExpected - pActual);

                phaseData[phase] = {
                    total: phaseIncs.reduce((sum, i) => sum + i.amount, 0),
                    paid: phaseIncs.filter(i => i.is_paid).reduce((sum, i) => sum + i.amount, 0),
                    actual_received: pActual,
                    expected_amount: pExpected
                };
            });

            if (calculatedDebtToCollect < 0) calculatedDebtToCollect = 0;

            const totalReceivedAmount = totalPhaseReceived + actualAdvanceReceived;
            const totalReceivedBeforeVat = Math.round(totalReceivedAmount / 1.08);
            const receivedPhaseBeforeVat = Math.round(totalPhaseReceived / 1.08);
            const unreceivedPhaseBeforeVat = Math.round(totalUnreceivedPhase / 1.08);
            
            const totalAllBeforeVat = totalReceivedBeforeVat + unreceivedPhaseBeforeVat;
            
            const totalExp = exp + remainingCost;
            const profit = totalAllBeforeVat - totalExp;
            const uncollectedProfit = totalReceivedBeforeVat - totalExp;

            return {
                project: name,
                contractValueAfterTax: details.contractValueAfterTax,
                totalContractAndPlhd: details.totalContractAndPlhd,
                debtToCollect: calculatedDebtToCollect,
                totalExpense: totalExp,
                totalActualIncome: actInc,
                advanceValue: advanceValue,
                totalPhaseReceived: totalPhaseReceived,
                totalUnreceivedPhase: totalUnreceivedPhase,
                receivedPhaseBeforeVat: receivedPhaseBeforeVat,
                unreceivedPhaseBeforeVat: unreceivedPhaseBeforeVat,
                totalReceivedBeforeVat: totalReceivedBeforeVat,
                totalAllBeforeVat: totalAllBeforeVat,
                totalReceivedAmount: totalReceivedAmount,
                uncollectedProfit: uncollectedProfit,
                profit: profit,
                phases: phaseData
            };
        });
    }, [allowedProjects, projectDetails, allowedTransactions, allowedIncomes, allPhases, expectedCosts]);

    const totals = useMemo(() => {
        return dashboardData.reduce((acc, row) => ({
            contractValueAfterTax: acc.contractValueAfterTax + (row.contractValueAfterTax || 0),
            totalContractAndPlhd: acc.totalContractAndPlhd + (row.totalContractAndPlhd || 0),
            debtToCollect: acc.debtToCollect + (row.debtToCollect || 0),
            totalExpense: acc.totalExpense + row.totalExpense,
            totalActualIncome: acc.totalActualIncome + row.totalActualIncome,
            advanceValue: acc.advanceValue + (row.advanceValue || 0),
            totalPhaseReceived: acc.totalPhaseReceived + (row.totalPhaseReceived || 0),
            totalUnreceivedPhase: acc.totalUnreceivedPhase + (row.totalUnreceivedPhase || 0),
            receivedPhaseBeforeVat: acc.receivedPhaseBeforeVat + (row.receivedPhaseBeforeVat || 0),
            unreceivedPhaseBeforeVat: acc.unreceivedPhaseBeforeVat + (row.unreceivedPhaseBeforeVat || 0),
            totalReceivedBeforeVat: acc.totalReceivedBeforeVat + (row.totalReceivedBeforeVat || 0),
            totalAllBeforeVat: acc.totalAllBeforeVat + (row.totalAllBeforeVat || 0),
            totalReceivedAmount: acc.totalReceivedAmount + row.totalReceivedAmount,
            uncollectedProfit: acc.uncollectedProfit + (row.uncollectedProfit || 0),
            profit: acc.profit + row.profit
        }), { contractValueAfterTax: 0, totalContractAndPlhd: 0, debtToCollect: 0, totalExpense: 0, totalActualIncome: 0, advanceValue: 0, totalPhaseReceived: 0, totalUnreceivedPhase: 0, receivedPhaseBeforeVat: 0, unreceivedPhaseBeforeVat: 0, totalReceivedBeforeVat: 0, totalAllBeforeVat: 0, totalReceivedAmount: 0, uncollectedProfit: 0, profit: 0 });
    }, [dashboardData]);

    const ROLE_RANK = {
        'ADMIN': 1,
        'QS': 2,
        'GIÁM ĐỐC': 3,
        'PHÓ GĐ': 3,
        'THƯ KÝ': 4,
        'KẾ TOÁN TỔNG HỢP': 5,
        'KẾ TOÁN THUẾ': 5,
        'KẾ TOÁN VẬT TƯ': 5,
        'KẾ TOÁN CHI PHÍ': 5,
        'KẾ TOÁN': 5,
        'CHT': 6,
        'GS': 7,
        'TESTER': 8
    };

    const ROLE_COLORS = {
        'ADMIN': 'bg-slate-800 text-slate-100',
        'QS': 'bg-indigo-100 text-indigo-700',
        'GIÁM ĐỐC': 'bg-amber-100 text-amber-800',
        'PHÓ GĐ': 'bg-amber-50 text-amber-700',
        'THƯ KÝ': 'bg-pink-100 text-pink-700',
        'KẾ TOÁN TỔNG HỢP': 'bg-emerald-100 text-emerald-700',
        'KẾ TOÁN THUẾ': 'bg-teal-100 text-teal-700',
        'KẾ TOÁN VẬT TƯ': 'bg-cyan-100 text-cyan-700',
        'KẾ TOÁN CHI PHÍ': 'bg-lime-100 text-lime-700',
        'CHT': 'bg-blue-100 text-blue-700',
        'GS': 'bg-sky-100 text-sky-700',
        'TESTER': 'bg-fuchsia-100 text-fuchsia-700'
    };

    const filteredUsers = usersList.filter(u => {
        const term = userSearchTerm.toLowerCase();
        return (
            (u.name || '').toLowerCase().includes(term) ||
            (u.username || '').toLowerCase().includes(term) ||
            (u.phone || '').toLowerCase().includes(term) ||
            (u.role || '').toLowerCase().includes(term)
        );
    }).sort((a, b) => {
        const rankA = ROLE_RANK[a.role?.toUpperCase()] || 99;
        const rankB = ROLE_RANK[b.role?.toUpperCase()] || 99;
        if (rankA !== rankB) return rankA - rankB;
        return (a.name || '').localeCompare(b.name || '');
    });

    const handleUploadUserSignature = async (id, file) => {
        if (!file) return;
        setIsLoading(true);
        const reader = new FileReader();
        reader.readAsDataURL(file);
        reader.onload = async () => {
            try {
                // Compress image before upload using Canvas
                const img = new Image();
                img.src = reader.result;
                img.onload = async () => {
                    try {
                        const canvas = document.createElement('canvas');
                        const MAX_WIDTH = 500;
                        const MAX_HEIGHT = 500;
                        let width = img.width;
                        let height = img.height;

                        if (width > height) {
                            if (width > MAX_WIDTH) {
                                height *= MAX_WIDTH / width;
                                width = MAX_WIDTH;
                            }
                        } else {
                            if (height > MAX_HEIGHT) {
                                width *= MAX_HEIGHT / height;
                                height = MAX_HEIGHT;
                            }
                        }

                        canvas.width = width;
                        canvas.height = height;
                        const ctx = canvas.getContext('2d');
                        ctx.fillStyle = "white"; // Ensure white background for JPEG
                        ctx.fillRect(0, 0, width, height);
                        ctx.drawImage(img, 0, 0, width, height);
                        
                        // Compress to JPEG with high quality
                        const finalBase64 = canvas.toDataURL('image/jpeg', 0.85);

                        const { error } = await supabase.from('users').update({ signature_url: finalBase64 }).eq('id', id);
                        if (error) throw error;
                        
                        setUsersList(usersList.map(u => u.id === id ? { ...u, signature_url: finalBase64 } : u));
                        showToast('Đã tải lên chữ ký thành công!');
                    } catch (error) {
                        showToast(`Không thể tải chữ ký: ${error.message || 'Lỗi Database (bạn đã tạo cột signature_url chưa?)'}`, 'error');
                    } finally {
                        setIsLoading(false);
                    }
                };
            } catch (error) {
                showToast(`Lỗi xử lý ảnh: ${error.message}`, 'error');
                setIsLoading(false);
            }
        };
        reader.onerror = () => {
            console.error('Lỗi đọc file');
            showToast('Không thể đọc file ảnh', 'error');
            setIsLoading(false);
        };
    };

    if (!isClient) {
        return (
            <div className="min-h-screen bg-slate-950 flex items-center justify-center">
                <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-indigo-500"></div>
            </div>
        );
    }

    if (!currentUser) return <LoginForm onLogin={handleLogin} usersList={usersList} systemConfig={systemConfig} isUsersLoaded={isUsersLoaded} refetchUsers={fetchUsers} />;

    return (
        <div className="mobile-scale-shell min-h-screen md:h-screen w-full overflow-y-auto md:overflow-y-hidden md:overflow-x-auto bg-slate-100 flex flex-col md:flex-row font-sans text-slate-800 relative print:block print:h-auto print:overflow-visible">
            {toast.show && (
                <div className={`fixed top-4 right-4 z-[9999] px-6 py-3 rounded-lg shadow-2xl flex items-center gap-3 animate-in slide-in-from-right font-bold text-white ${toast.type === 'error' ? 'bg-red-600' : 'bg-green-600'}`}>
                    {toast.type === 'error' ? <AlertCircle size={20} /> : <CheckCircle2 size={20} />}
                    {toast.msg}
                </div>
            )}

            <Sidebar 
                currentUser={currentUser}
                activeTab={activeTab}
                setActiveTab={setActiveTab}
                deleteRequests={deleteRequests}
                projects={allowedProjects}
                selectedProject={selectedProject}
                setSelectedProject={setSelectedProject}
                handleLogout={() => {
                    setCurrentUser(null);
                }}
                canViewDashboard={canViewDashboard}
                canViewReports={canViewReports}
                canInputData={canInputData}
                canCreateDNTT={canCreateDNTT}
                canManageSystem={canManageSystem}
                canManageUsers={canManageUsers}
                canViewApprovals={canViewApprovals}
                dnttList={allowedDnttList}
                partnerDebts={allowedPartnerDebts}
                expectedInvoices={expectedInvoices}
                notifications={notifications}
                onMarkNotificationsRead={handleMarkNotificationsRead}
                onClearNotifications={handleClearNotifications}
                onNotificationOpen={handleNotificationOpen}
                STATUSES={STATUSES}
                onDeleteProject={handleDeleteProject}
                systemConfig={systemConfig}
                onOpenSystemConfig={() => setIsSystemConfigModalOpen(true)}
                onOpenSignatureScanner={() => setIsSignatureScannerOpen(true)}
                usersList={usersList}
            />

            <main className="flex-1 min-w-0 p-4 md:p-8 md:overflow-y-auto md:overflow-x-auto print:block print:p-0 print:m-0 print:overflow-visible">
                {isLoading && (
                    <div className="fixed inset-0 bg-white/30 z-[200] flex items-center justify-center backdrop-blur-sm">
                        <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-blue-600"></div>
                    </div>
                )}

                {activeTab === 'home' && isTabAllowed('home', currentUser, systemConfig) && (
                    <HomeDashboard
                        currentUser={currentUser}
                        projects={allowedProjects}
                        dashboardData={dashboardData}
                        transactions={allowedTransactions}
                        incomes={allowedIncomes}
                        dnttList={allowedDnttList}
                        STATUSES={STATUSES}
                        setActiveTab={setActiveTab}
                        onProjectSelect={(projectName) => {
                            setSelectedProject(projectName);
                            setActiveTab('project-detail');
                        }}
                    />
                )}

                {activeTab === 'dashboard' && <Dashboard filteredDashboardData={dashboardData} allPhases={allPhases} handleTogglePhasePaid={handleTogglePhasePaid} handleSaveRemainingCost={handleSaveRemainingCost} handleCopyTable={handleCopyTable} exportTableToExcel={exportTableToExcel} onProjectDoubleClick={handleProjectDoubleClick} systemConfig={systemConfig} onSaveConfig={handleSaveSystemConfig} currentUser={currentUser} />}
                
                {activeTab === 'revenue-cost' && <RevenueCostReport projects={allowedProjects} transactions={transactions} incomeMonthEntries={incomeMonthEntries} handleCopyTable={handleCopyTable} exportTableToExcel={exportTableToExcel} onProjectDoubleClick={handleProjectDoubleClick} />}
                {activeTab === 'expense-summary' && <ExpenseSummary projects={allowedProjects} projectDetails={projectDetails} transactions={transactions} dashboardData={dashboardData} incomeMonthEntries={incomeMonthEntries} handleCopyTable={handleCopyTable} exportTableToExcel={exportTableToExcel} onProjectDoubleClick={handleProjectDoubleClick} handleSaveTransactionValue={handleSaveTransactionValue} />}
                
                {activeTab === 'history' && <HistoryTable transactions={transactions} selectedProject={''} projects={allowedProjects} handleEdit={handleEditTransaction} handleDelete={handleDeleteTransaction} handleDeleteAll={handleDeleteAllTransactions} canDelete={canManageSystem} isAdmin={role === 'ADMIN'} setIsPasting={setIsPasting} handleCopyTable={handleCopyTable} exportTableToExcel={exportTableToExcel} systemConfig={systemConfig} initialSearchNote={historySearchTerm} highlightedReqId={highlightedReqId} setHighlightedReqId={setHighlightedReqId} deleteRequests={deleteRequests} isReadOnly={isKeToanThue} onOpenDntt={role === 'ADMIN' ? handleOpenDnttFromHistory : undefined} />}
                
                {activeTab === 'input' && <InputForm transactions={transactions} projects={allowedProjects} onSubmit={handleAddData} onAddDebt={handleAddDebt} isLoading={isLoading} editData={editTransaction} incomes={incomes} onCancel={() => { setActiveTab(previousTab || 'history'); setEditTransaction(null); }} systemConfig={systemConfig} currentUser={currentUser} onEditIncome={handleEditTransaction} onDeleteIncome={handleDeleteIncome} deleteRequests={deleteRequests} />}
                
                {activeTab === 'partner-debts' && <PartnerDebts debts={allowedPartnerDebts} projects={allowedProjects} onAddDebt={handleAddDebt} onUpdateDebtStatus={handleUpdateDebtStatus} onDeleteDebt={handleDeleteDebt} isLoading={isLoading} currentUser={currentUser} dnttList={dnttList} deleteRequests={deleteRequests} />}
                
                {activeTab === 'customer-debts' && <CustomerDebts incomes={allowedIncomes} projects={allowedProjects} showToast={showToast} refreshData={fetchData} />}
                

                
                {activeTab === 'employee-salary' && isTabAllowed('employee-salary', currentUser, systemConfig) && <EmployeeSalary currentUser={currentUser} usersList={usersList} projects={allowedProjects} refreshData={fetchData} />}
                
                {(activeTab === 'dntt' || activeTab === 'approvals' || activeTab === 'dntt-approvals') && (
                    <ApprovalWorkflow 
                        activeTab={activeTab === 'dntt-approvals' ? 'approvals' : activeTab}
                        currentUser={currentUser}
                        usersList={usersList}
                        projects={allowedProjects}
                        dnttList={allowedDnttList}
                        transactions={transactions}
                        onAddDNTT={handleAddDNTT}
                        onUpdateDNTT={handleUpdateDNTT}
                        onUpdateLocalDNTT={(id, updates) => setDnttList(prev => prev.map(item => item.id === id ? { ...item, ...updates } : item))}
                        onUpdateStatus={handleUpdateApprovalStatus}
                        onAccountDNTT={handleAccountDNTT}
                        onDeleteApproval={handleDeleteApproval}
                        onAddDebt={handleAddDebt}
                        isLoading={isLoading}
                        STATUSES={STATUSES}
                        ROLES={ROLES}
                        systemConfig={systemConfig}
                        onNavigateToProject={(projectName) => {
                            setSelectedProject(projectName);
                            setActiveTab('project-detail');
                        }}
                        onNavigateToHistoryWithId={handleNavigateToHistoryWithId}
                        deleteRequests={deleteRequests}
                    />
                )}

                {dnttPrintId && (
                    <ApprovalWorkflow
                        printOnly
                        openPrintId={dnttPrintId}
                        onPrintClosed={() => setDnttPrintId(null)}
                        activeTab="approvals"
                        currentUser={currentUser}
                        usersList={usersList}
                        projects={allowedProjects}
                        dnttList={allowedDnttList}
                        transactions={transactions}
                        onUpdateLocalDNTT={(id, updates) => setDnttList(prev => prev.map(item => item.id === id ? { ...item, ...updates } : item))}
                        onUpdateStatus={handleUpdateApprovalStatus}
                        isLoading={isLoading}
                        STATUSES={STATUSES}
                        ROLES={ROLES}
                        systemConfig={systemConfig}
                        deleteRequests={deleteRequests}
                    />
                )}

                {activeTab === 'projects' && (
                    <ProjectManager 
                        currentUser={currentUser}
                        projects={projects}
                        projectDetails={projectDetails}
                        onUpsertProject={handleUpsertProject}
                        onDeleteProject={handleDeleteProject}
                        isLoading={isLoading}
                        usersList={usersList}
                    />
                )}



                {activeTab === 'materials' && (
                    <div className="flex flex-col space-y-4 animate-in fade-in duration-500">
                        <div className="flex gap-4 border-b sticky top-[56px] md:top-0 bg-slate-50/90 backdrop-blur-md z-10 pt-2 pb-2 px-2 rounded-t-xl mb-4 shadow-sm overflow-x-auto whitespace-nowrap custom-scrollbar">
                            <button onClick={() => setMaterialSubTab('catalog')} className={`shrink-0 px-4 py-2 font-bold transition ${materialSubTab === 'catalog' ? 'border-b-2 border-blue-600 text-blue-600' : 'text-slate-500 hover:text-slate-700'}`}>Vật tư order</button>
                            <button onClick={() => setMaterialSubTab('order')} className={`shrink-0 px-4 py-2 font-bold transition ${materialSubTab === 'order' ? 'border-b-2 border-blue-600 text-blue-600' : 'text-slate-500 hover:text-slate-700'}`}>Đặt Vật Tư</button>
                            <button onClick={() => setMaterialSubTab('processing')} className={`shrink-0 px-4 py-2 font-bold transition ${materialSubTab === 'processing' ? 'border-b-2 border-blue-600 text-blue-600' : 'text-slate-500 hover:text-slate-700'}`}>Đang xử lý</button>

                            {['ADMIN', 'CHỈ HUY TRƯỞNG', 'CHT', 'GIÁM SÁT', 'GS', 'KẾ TOÁN VẬT TƯ'].includes(currentUser?.role?.toUpperCase()) && (
                                <>
                                    <button onClick={() => setMaterialSubTab('warehouse')} className={`shrink-0 px-4 py-2 font-bold transition ${materialSubTab === 'warehouse' ? 'border-b-2 border-blue-600 text-blue-600' : 'text-slate-500 hover:text-slate-700'}`}>Kho Vật Tư</button>
                                    <button onClick={() => setMaterialSubTab('purchase_invoices')} className={`shrink-0 px-4 py-2 font-bold transition ${materialSubTab === 'purchase_invoices' ? 'border-b-2 border-blue-600 text-blue-600' : 'text-slate-500 hover:text-slate-700'}`}>HĐ mua vào</button>
                                    <button onClick={() => setMaterialSubTab('supplier_debt')} className={`shrink-0 px-4 py-2 font-bold transition ${materialSubTab === 'supplier_debt' ? 'border-b-2 border-blue-600 text-blue-600' : 'text-slate-500 hover:text-slate-700'}`}>Công nợ NCC</button>
                                </>
                            )}
                        </div>
                        {materialSubTab === 'warehouse' && ['ADMIN', 'CHỈ HUY TRƯỞNG', 'CHT', 'GIÁM SÁT', 'GS', 'KẾ TOÁN VẬT TƯ'].includes(currentUser?.role?.toUpperCase()) ? (
                            <MaterialWarehouse 
                                currentUser={currentUser} 
                                projects={allowedProjects} 
                                showToast={showToast} 
                                realtimeVersion={realtimeVersion}
                                setMaterialSubTab={setMaterialSubTab}
                            />
                        ) : materialSubTab === 'supplier_debt' && ['ADMIN', 'CHỈ HUY TRƯỞNG', 'CHT', 'GIÁM SÁT', 'GS', 'KẾ TOÁN VẬT TƯ'].includes(currentUser?.role?.toUpperCase()) ? (
                            <SupplierDebt 
                                currentUser={currentUser} 
                                projects={allowedProjects} 
                                showToast={showToast} 
                            />
                        ) : materialSubTab === 'purchase_invoices' && ['ADMIN', 'CHỈ HUY TRƯỞNG', 'CHT', 'GIÁM SÁT', 'GS', 'KẾ TOÁN VẬT TƯ'].includes(currentUser?.role?.toUpperCase()) ? (
                            <PurchaseInvoices 
                                currentUser={currentUser} 
                                projects={allowedProjects} 
                                showToast={showToast} 
                            />
                        ) : materialSubTab === 'processing' ? (
                            <MaterialProcessing 
                                currentUser={currentUser} 
                                usersList={usersList}
                                projects={allowedProjects} 
                                showToast={showToast} 
                                onCreateAccountingRequest={handleCreateAccountingRequest}
                                onUpdateAccountingRequest={handleUpdateAccountingRequest}
                                dnttList={allowedDnttList}
                                onNavigateToEdit={(order) => {
                                    setMaterialActionOrder({ order, action: 'edit' });
                                    setMaterialSubTab('order');
                                }}
                                onNavigateToDetail={(order) => {
                                    setMaterialActionOrder({ order, action: 'detail' });
                                    setMaterialSubTab('order');
                                }}
                            />
                        ) : materialSubTab === 'order' ? (
                                <MaterialOrder 
                                    currentUser={currentUser}
                                    usersList={usersList}
                                    projects={allowedProjects}
                                    showToast={showToast}
                                    actionOrder={materialActionOrder}
                                    onActionComplete={() => setMaterialActionOrder(null)}
                                    onCreateAccountingRequest={handleCreateAccountingRequest}
                                    dnttList={allowedDnttList}
                                    onUpdateAccountingRequest={handleUpdateAccountingRequest}
                                    realtimeVersion={realtimeVersion}
                                />
                        ) : materialSubTab === 'catalog' ? (
                                <MaterialCatalog 
                                    projects={allowedProjects} 
                                    showToast={showToast} 
                                    realtimeVersion={realtimeVersion}
                                />
                        ) : materialSubTab === 'manage-ho' ? (
                            <MaterialOrderManager 
                                currentUser={currentUser}
                                usersList={usersList}
                                projects={allowedProjects.filter(p => p.project_type === 'TỔNG THẦU MUA HỘ')}
                                dnttList={allowedDnttList}
                                isMuaHoManager={true}
                                transactions={transactions}
                                showToast={showToast}
                                onNavigateToHistory={(searchTerm) => {
                                    setHistorySearchTerm(searchTerm);
                                    setActiveTab('history');
                                }}
                                onNavigateToProject={(projectName) => {
                                    setSelectedProject(projectName);
                                    setActiveTab('project-detail');
                                }}
                                onNavigateToHistoryWithId={handleNavigateToHistoryWithId}
                                refreshData={fetchData}
                                realtimeVersion={realtimeVersion}
                                deleteRequests={deleteRequests}
                            />
                        ) : (
                            <MaterialOrderManager 
                                currentUser={currentUser}
                                usersList={usersList}
                                projects={allowedProjects.filter(p => p.project_type !== 'TỔNG THẦU MUA HỘ')}
                                dnttList={allowedDnttList}
                                showToast={showToast}
                                onNavigateToHistory={(searchTerm) => {
                                    setHistorySearchTerm(searchTerm);
                                    setActiveTab('history');
                                }}
                                onNavigateToProject={(projectName) => {
                                    setSelectedProject(projectName);
                                    setActiveTab('project-detail');
                                }}
                                onNavigateToHistoryWithId={handleNavigateToHistoryWithId}
                                refreshData={fetchData}
                                realtimeVersion={realtimeVersion}
                                deleteRequests={deleteRequests}
                            />
                        )}
                    </div>
                )}

                {activeTab === 'expected-invoices' && (
                    <ExpectedInvoices 
                        projects={allowedProjects} 
                        projectDetails={projectDetails}
                        currentUser={currentUser}
                        incomes={allowedIncomes}
                        transactions={allowedTransactions}
                        handleCopyTable={handleCopyTable}
                        exportTableToExcel={exportTableToExcel}
                        onAddTransaction={handleAddData}
                        showToast={showToast}
                        usersList={usersList}
                        deleteRequests={deleteRequests}
                        refreshData={fetchData}
                        onNavigateToProject={(projectName) => {
                            setSelectedProject(projectName);
                            setActiveTab('project-detail');
                        }}
                    />
                )}

                {activeTab === 'project-detail' && (
                    <div className="animate-in fade-in duration-500">
                        <header className="mb-6">
                            <h2 className="text-2xl font-bold text-slate-800">Chi tiết Công trình: {selectedProject}</h2>
                            <p className="text-slate-500 text-sm mt-1">Thông tin chi tiết và các giao dịch liên quan.</p>
                        </header>
                        {currentUser?.canViewFinance !== false && (
                            <>
                                <div className="grid grid-cols-1 md:grid-cols-3 gap-6 mb-8">
                                    <div className="bg-blue-600 p-6 rounded-2xl text-white shadow-lg">
                                        <p className="text-xs font-bold uppercase opacity-80">Tổng HĐ & PLHĐ</p>
                                        <p className="text-3xl font-black mt-2" title={`Hợp đồng: ${formatCurrency(projectDetails[selectedProject]?.contractValueAfterTax || 0)}
PLHĐ 1: ${formatCurrency(projectDetails[selectedProject]?.debtToCollect || 0)}
Các PLHĐ khác: ${formatCurrency(projectDetails[selectedProject]?.extraPlhdTotal || 0)}`}>
                                            {formatCurrency(projectDetails[selectedProject]?.totalContractAndPlhd || 0)}
                                        </p>
                                    </div>
                                    <div className="bg-amber-500 p-6 rounded-2xl text-white shadow-lg">
                                        <p className="text-xs font-bold uppercase opacity-80">Đã Tạm ứng</p>
                                        <p className="text-3xl font-black mt-2">{formatCurrency(projectDetails[selectedProject]?.advanceValue || 0)}</p>
                                    </div>
                                    <div className="bg-slate-800 p-6 rounded-2xl text-white shadow-lg">
                                        <p className="text-xs font-bold uppercase opacity-80">Tổng Chi Phí</p>
                                        <p className="text-3xl font-black mt-2">{formatCurrency(allowedTransactions.filter(t => t.project_name === selectedProject).reduce((sum, t) => sum + (t.debit || 0), 0))}</p>
                                    </div>
                                </div>
                                <div className="bg-white rounded-2xl shadow-sm border border-slate-200 overflow-hidden mb-8">
                                    <h3 className="bg-emerald-600 text-white p-4 font-bold uppercase text-sm flex items-center justify-between">
                                        <div className="flex items-center gap-2">Chi tiết hóa đơn - thực tế</div>
                                        <div className="flex items-center gap-2 print:hidden">
                                            <button onClick={() => {
                                                const el = document.getElementById('income-table');
                                                if(el) {
                                                    const contractVal = formatCurrency(projectDetails[selectedProject]?.totalContractAndPlhd || 0);
                                                    const advVal = formatCurrency(projectDetails[selectedProject]?.advanceValue || 0);
                                                    const totalExp = formatCurrency(allowedTransactions.filter(t => t.project_name === selectedProject).reduce((sum, t) => sum + (t.debit || 0), 0));

                                                    const printCSS = `
                                                        *{box-sizing:border-box;margin:0;padding:0}
                                                        body{font-family:Arial,sans-serif;font-size:10px;padding:20px;color:#000!important;background:#fff!important}
                                                        h2{text-align:center;font-size:15px;margin-bottom:12px;font-weight:bold;color:#000!important;text-transform:uppercase;letter-spacing:0.5px}
                                                        .header-summary{display:flex;gap:15px;margin-bottom:20px;justify-content:center}
                                                        .summary-box{border:1px solid #aaa;padding:8px 12px;border-radius:6px;text-align:center;min-width:160px;background:#f8fafc!important}
                                                        .summary-box p{font-size:8px;text-transform:uppercase;color:#475569;font-weight:bold;margin-bottom:2px}
                                                        .summary-box h3{font-size:13px;font-weight:900;color:#0f172a!important}
                                                        .print-container{display:flex;justify-content:center;width:100%}
                                                        table{border-collapse:collapse;width:100%;font-size:9px;border:1px solid #aaa}
                                                        th,td{border:1px solid #aaa!important;padding:5px 6px!important;text-align:right!important;vertical-align:middle!important;color:#000!important}
                                                        thead th{background:#e2e8f0!important;font-weight:bold;text-align:center!important}
                                                        tbody tr:nth-child(even) td{background:#f8fafc!important}
                                                        button, svg, .absolute{display:none!important}
                                                        input, select{border:none!important;background:transparent!important;outline:none!important;pointer-events:none!important;text-align:inherit!important;font-weight:inherit!important;color:inherit!important;font-size:inherit!important}
                                                        @media print{body{padding:10px}@page{size:landscape;margin:1cm}}
                                                    `;

                                                    const w = window.open('','_blank','width=1400,height=800');
                                                    w.document.write(`
                                                        <html>
                                                        <head>
                                                            <title>Chi tiết hóa đơn - ${selectedProject}</title>
                                                            <style>${printCSS}</style>
                                                        </head>
                                                        <body>
                                                            <h2>Chi tiết Công trình: ${selectedProject}</h2>
                                                            <div class="header-summary">
                                                                <div class="summary-box">
                                                                    <p>Tổng HĐ & PLHĐ</p>
                                                                    <h3>${contractVal}</h3>
                                                                </div>
                                                                <div class="summary-box">
                                                                    <p>Đã Tạm ứng</p>
                                                                    <h3>${advVal}</h3>
                                                                </div>
                                                                <div class="summary-box">
                                                                    <p>Tổng Chi Phí</p>
                                                                    <h3>${totalExp}</h3>
                                                                </div>
                                                            </div>
                                                            <div class="print-container">
                                                                ${el.outerHTML}
                                                            </div>
                                                        </body>
                                                        </html>
                                                    `);
                                                    w.document.close();
                                                    setTimeout(()=>{w.print();},800);
                                                }
                                            }} className="bg-emerald-700 hover:bg-emerald-800 text-white px-3 py-1 rounded text-xs flex items-center gap-1 transition shadow">
                                                <Printer size={14} /> In
                                            </button>
                                            {Object.values(incomeTableCols).some(v => !v) && (
                                                <button onClick={() => setIncomeTableCols({
                                                    ngayHd: true, ngayTt: true, dot: true, soHd: true, truocThue: true, vat: true, sauThue: true, thucNhanHstt: true, canTru: true, thucNhanThucTe: true, thucNhanGomCanTru: true
                                                })} className="bg-slate-700 hover:bg-slate-800 text-white px-3 py-1 rounded text-xs flex items-center gap-1 transition shadow">
                                                    <Eye size={14} /> Khôi phục cột
                                                </button>
                                            )}
                                            <button onClick={() => exportTableToExcel('income-table', `Chi_tiet_thu_${selectedProject}`)} className="bg-emerald-700 hover:bg-emerald-800 text-white px-3 py-1 rounded text-xs flex items-center gap-1 transition shadow">
                                                <Download size={14} /> Xuất Excel
                                            </button>
                                        </div>
                                    </h3>
                                    <div className="overflow-x-auto">
                                        <table id="income-table" className="w-full text-left min-w-[600px]">
                                            <thead>
                                                <tr className="bg-slate-50 border-b whitespace-nowrap">
                                                    {incomeTableCols.ngayHd && <th className="p-3 font-bold text-slate-700 text-center relative group">Ngày HĐ<button onClick={() => setIncomeTableCols(prev => ({...prev, ngayHd: false}))} className="absolute top-1 left-1 opacity-0 group-hover:opacity-100 text-slate-400 hover:text-red-500 transition-all p-1 bg-slate-200/50 rounded" title="Ẩn cột này"><EyeOff size={14} /></button></th>}
                                                    {incomeTableCols.ngayTt && <th className="p-3 font-bold text-slate-700 text-center relative group">Ngày TT<button onClick={() => setIncomeTableCols(prev => ({...prev, ngayTt: false}))} className="absolute top-1 left-1 opacity-0 group-hover:opacity-100 text-slate-400 hover:text-red-500 transition-all p-1 bg-slate-200/50 rounded" title="Ẩn cột này"><EyeOff size={14} /></button></th>}
                                                    {incomeTableCols.dot && <th className="p-3 font-bold text-slate-700 text-center relative group">Đợt<button onClick={() => setIncomeTableCols(prev => ({...prev, dot: false}))} className="absolute top-1 left-1 opacity-0 group-hover:opacity-100 text-slate-400 hover:text-red-500 transition-all p-1 bg-slate-200/50 rounded" title="Ẩn cột này"><EyeOff size={14} /></button></th>}
                                                    {incomeTableCols.soHd && <th className="p-3 font-bold text-slate-700 text-center relative group">Số HĐ<button onClick={() => setIncomeTableCols(prev => ({...prev, soHd: false}))} className="absolute top-1 left-1 opacity-0 group-hover:opacity-100 text-slate-400 hover:text-red-500 transition-all p-1 bg-slate-200/50 rounded" title="Ẩn cột này"><EyeOff size={14} /></button></th>}
                                                    {incomeTableCols.truocThue && <th className="p-3 font-bold text-slate-700 text-right relative group">Trước thuế<button onClick={() => setIncomeTableCols(prev => ({...prev, truocThue: false}))} className="absolute top-1 left-1 opacity-0 group-hover:opacity-100 text-slate-400 hover:text-red-500 transition-all p-1 bg-slate-200/50 rounded" title="Ẩn cột này"><EyeOff size={14} /></button></th>}
                                                    {incomeTableCols.vat && <th className="p-3 font-bold text-slate-700 text-right relative group">VAT<button onClick={() => setIncomeTableCols(prev => ({...prev, vat: false}))} className="absolute top-1 left-1 opacity-0 group-hover:opacity-100 text-slate-400 hover:text-red-500 transition-all p-1 bg-slate-200/50 rounded" title="Ẩn cột này"><EyeOff size={14} /></button></th>}
                                                    {incomeTableCols.sauThue && <th className="p-3 font-bold text-slate-700 text-right relative group">Sau thuế<button onClick={() => setIncomeTableCols(prev => ({...prev, sauThue: false}))} className="absolute top-1 left-1 opacity-0 group-hover:opacity-100 text-slate-400 hover:text-red-500 transition-all p-1 bg-slate-200/50 rounded" title="Ẩn cột này"><EyeOff size={14} /></button></th>}
                                                    {incomeTableCols.thucNhanHstt && <th className="p-3 font-bold text-slate-700 text-right relative group">HSTT<button onClick={() => setIncomeTableCols(prev => ({...prev, thucNhanHstt: false}))} className="absolute top-1 left-1 opacity-0 group-hover:opacity-100 text-slate-400 hover:text-red-500 transition-all p-1 bg-slate-200/50 rounded" title="Ẩn cột này"><EyeOff size={14} /></button></th>}
                                                    {incomeTableCols.canTru && <th className="p-3 font-bold text-slate-700 text-right text-amber-600 relative group">Cấn trừ<button onClick={() => setIncomeTableCols(prev => ({...prev, canTru: false}))} className="absolute top-1 left-1 opacity-0 group-hover:opacity-100 text-slate-400 hover:text-red-500 transition-all p-1 bg-slate-200/50 rounded" title="Ẩn cột này"><EyeOff size={14} /></button></th>}
                                                    {incomeTableCols.thucNhanThucTe && <th className="p-3 font-bold text-slate-700 text-center relative group">Thực tế<button onClick={() => setIncomeTableCols(prev => ({...prev, thucNhanThucTe: false}))} className="absolute top-1 left-1 opacity-0 group-hover:opacity-100 text-slate-400 hover:text-red-500 transition-all p-1 bg-slate-200/50 rounded" title="Ẩn cột này"><EyeOff size={14} /></button></th>}
                                                    {incomeTableCols.thucNhanGomCanTru && <th className="p-3 font-bold text-slate-700 text-center w-64 relative group">TN HSTT<button onClick={() => setIncomeTableCols(prev => ({...prev, thucNhanGomCanTru: false}))} className="absolute top-1 left-1 opacity-0 group-hover:opacity-100 text-slate-400 hover:text-red-500 transition-all p-1 bg-slate-200/50 rounded" title="Ẩn cột này"><EyeOff size={14} /></button></th>}
                                                    {(canManageSystem || role === 'ADMIN') && <th className="p-3 font-bold text-slate-700 text-center">Fix</th>}
                                                </tr>
                                            </thead>
                                            <tbody>
                                                {(() => {
                                                    const allProjectIncomes = allowedIncomes.filter(i => i.project_name === selectedProject);
                                                    const invoiceRecords = allProjectIncomes.filter(i => getIncomeType(i) === 'INCOME_INVOICE');
                                                    const currentProjectObj = projects.find(p => p.name === selectedProject) || {};
                                                    const projDetails = projectDetails[selectedProject] || {};

                                                    const settlementVal = Number(projDetails.settlementValue || currentProjectObj.settlement_value || currentProjectObj.settlementValue) || 0;
                                                    const gtblVal = Number(projDetails.gtblValue || currentProjectObj.gtbl_value || currentProjectObj.gtblValue) || 0;

                                                    const uniquePhases = sortPhases([...allProjectIncomes.map(i => i.phase)]);

                                                    if (uniquePhases.length === 0) {
                                                        return (
                                                            <tr>
                                                                <td colSpan={12} className="p-4 text-center text-slate-500">Chưa có dữ liệu thu</td>
                                                            </tr>
                                                        );
                                                    }

                                                    const phaseRows = uniquePhases.map(phase => {
                                                        const phaseInvoices = invoiceRecords.filter(i => i.phase === phase);
                                                        const phaseReals = allProjectIncomes.filter(i => i.phase === phase && getIncomeType(i) === 'INCOME_REAL');
                                                        
                                                        if (phaseInvoices.length > 0) {
                                                            const sortedInvs = [...phaseInvoices].sort((a, b) => {
                                                                const getInvNo = (inv) => {
                                                                    if (inv.invoice_no) return inv.invoice_no;
                                                                    if (inv.note) {
                                                                        try {
                                                                            const p = JSON.parse(inv.note);
                                                                            if (p?.invoice_no) return p.invoice_no;
                                                                        } catch(e) {}
                                                                    }
                                                                    return '';
                                                                };
                                                                const noA = Boolean(getInvNo(a));
                                                                const noB = Boolean(getInvNo(b));
                                                                if (noA !== noB) return noB ? 1 : -1;
                                                                const amtA = Number(a.post_tax_amount || a.amount) || 0;
                                                                const amtB = Number(b.post_tax_amount || b.amount) || 0;
                                                                if (amtA !== amtB) return amtB - amtA;
                                                                return new Date(b.date || 0) - new Date(a.date || 0);
                                                            });

                                                            const primaryInvoice = sortedInvs[0];

                                                            const totalAmount = phaseInvoices.reduce((sum, inv) => sum + (Number(inv.amount) || 0), 0);
                                                            const totalVat = phaseInvoices.reduce((sum, inv) => sum + (Number(inv.vat_amount) || 0), 0);
                                                            const totalPostTax = phaseInvoices.reduce((sum, inv) => sum + (Number(inv.post_tax_amount || inv.amount) || 0), 0);

                                                            const invoiceNos = phaseInvoices.map(inv => {
                                                                let no = inv.invoice_no || '';
                                                                if (inv.note) {
                                                                    try {
                                                                        const parsed = JSON.parse(inv.note);
                                                                        if (parsed && typeof parsed === 'object' && parsed.invoice_no) no = parsed.invoice_no;
                                                                    } catch(e) {}
                                                                }
                                                                return no;
                                                            }).filter(Boolean);
                                                            const combinedInvoiceNo = [...new Set(invoiceNos)].join(', ');

                                                            return [{
                                                                ...primaryInvoice,
                                                                amount: totalAmount,
                                                                vat_amount: totalVat,
                                                                post_tax_amount: totalPostTax,
                                                                _combinedInvoiceNo: combinedInvoiceNo,
                                                                _phaseReals: phaseReals,
                                                                _allPhaseInvoices: phaseInvoices,
                                                                _isRealOnly: false
                                                            }];
                                                        } else if (phaseReals.length > 0) {
                                                            // Đợt chỉ có INCOME_REAL - tạo dòng đại diện
                                                            const latestReal = phaseReals.sort((a, b) => new Date(b.date || 0) - new Date(a.date || 0))[0];
                                                            return [{ 
                                                                ...latestReal, 
                                                                _isRealOnly: true, 
                                                                _phaseReals: phaseReals,
                                                                _allPhaseInvoices: []
                                                            }];
                                                        } else {
                                                            return [];
                                                        }
                                                    }).flat();

                                                    const totalTruocThue = invoiceRecords.reduce((sum, i) => sum + (i.amount || 0), 0);
                                                    const totalVat = invoiceRecords.reduce((sum, i) => sum + (i.vat_amount || 0), 0);
                                                    const totalSauThue = invoiceRecords.reduce((sum, i) => sum + (i.post_tax_amount || i.amount || 0), 0);
                                                    
                                                    // Bug 2 fix: HSTT là giá trị duy nhất cho mỗi đợt (không cộng dồn)
                                                    const totalHstt = uniquePhases.reduce((sum, phase) => {
                                                        const phaseInvs = invoiceRecords.filter(i => i.phase === phase);
                                                        // Lấy giá trị HSTT mới nhất cho đợt này
                                                        const sorted = [...phaseInvs].sort((a, b) => new Date(b.date || 0) - new Date(a.date || 0));
                                                        let expectedForPhase = 0;
                                                        for (const inv of sorted) {
                                                            if (inv.note) {
                                                                try {
                                                                    const parsed = JSON.parse(inv.note);
                                                                    if (parsed && typeof parsed === 'object') {
                                                                        if (parsed.is_offset) {
                                                                            expectedForPhase = 0;
                                                                            break;
                                                                        }
                                                                        if ('actual_received_amount' in parsed) {
                                                                            expectedForPhase = Number(parsed.actual_received_amount) || 0;
                                                                            break;
                                                                        }
                                                                    }
                                                                } catch(e) {}
                                                            }
                                                        }
                                                        return sum + expectedForPhase;
                                                    }, 0);

                                                    const totalDeduction = uniquePhases.reduce((sum, phase) => {
                                                        const phaseReals = allProjectIncomes.filter(i => i.phase === phase && getIncomeType(i) === 'INCOME_REAL');
                                                        const deductionForPhase = phaseReals.reduce((acc, inc) => {
                                                            let val = 0;
                                                            if (inc.note) {
                                                                try {
                                                                    const parsed = JSON.parse(inc.note);
                                                                    if (parsed && typeof parsed === 'object' && parsed.deduction_amount) {
                                                                        val = Number(parsed.deduction_amount);
                                                                    }
                                                                } catch(e) {}
                                                            }
                                                            return acc + val;
                                                        }, 0);
                                                        return sum + deductionForPhase;
                                                    }, 0);

                                                    const totalExpected = uniquePhases.reduce((sum, phase) => {
                                                        const phaseInvs = invoiceRecords.filter(i => i.phase === phase);
                                                        const sorted = [...phaseInvs].sort((a, b) => new Date(b.date || 0) - new Date(a.date || 0));
                                                        let expectedForPhase = 0;
                                                        for (const inv of sorted) {
                                                            if (inv.note) {
                                                                try {
                                                                    const parsed = JSON.parse(inv.note);
                                                                    if (parsed && typeof parsed === 'object') {
                                                                        if (parsed.is_offset) {
                                                                            expectedForPhase = 0;
                                                                            break;
                                                                        }
                                                                        if ('actual_received_amount' in parsed) {
                                                                            expectedForPhase = Number(parsed.actual_received_amount) || 0;
                                                                            break;
                                                                        }
                                                                    }
                                                                } catch(e) {}
                                                            }
                                                        }
                                                        if (expectedForPhase === 0 && (phase === 'Tạm ứng' || phase?.toLowerCase() === 'tạm ứng')) {
                                                            const proj = allowedProjects.find(p => p.name === selectedProject);
                                                            expectedForPhase = Number(proj?.advance_value) || 0;
                                                        }
                                                        return sum + expectedForPhase;
                                                    }, 0);
                                                    
                                                    const totalReal = uniquePhases.reduce((sum, phase) => {
                                                        const realRows = allProjectIncomes.filter(inc => inc.phase === phase && getIncomeType(inc) === 'INCOME_REAL');
                                                        const realSum = realRows.reduce((s, inc) => {
                                                            let val = 0;
                                                            if (inc.note) {
                                                                try {
                                                                    const parsed = JSON.parse(inc.note);
                                                                    if (parsed && typeof parsed === 'object') {
                                                                        const act = Number(parsed.actual_received_amount) || 0;
                                                                        const ded = Number(parsed.deduction_amount) || 0;
                                                                        val = act + ded;
                                                                    }
                                                                } catch(e) {}
                                                            }
                                                            return s + val;
                                                        }, 0);
                                                        return sum + realSum;
                                                    }, 0);
                                                    
                                                    const totalRealCash = uniquePhases.reduce((sum, phase) => {
                                                        const realRows = allProjectIncomes.filter(inc => inc.phase === phase && getIncomeType(inc) === 'INCOME_REAL');
                                                        const realCashSum = realRows.reduce((s, inc) => {
                                                            let val = 0;
                                                            if (inc.note) {
                                                                try {
                                                                    const parsed = JSON.parse(inc.note);
                                                                    if (parsed && typeof parsed === 'object') {
                                                                        val = Number(parsed.actual_received_amount) || 0;
                                                                    }
                                                                } catch(e) {}
                                                            }
                                                            return s + val;
                                                        }, 0);
                                                        return sum + realCashSum;
                                                    }, 0);

                                                    const totalCount = invoiceRecords.length;

                                                    return (
                                                        <>
                                                            {phaseRows.map(i => (
                                                                <tr key={i.id} className={`border-b hover:bg-slate-50 ${i._isRealOnly ? 'bg-amber-50/50' : ''}`}>
                                                                    {incomeTableCols.ngayHd && <td className="p-3 text-center">{i._isRealOnly ? '-' : (formatDateVN(getIncomeInvoiceDate(i)) || '-')}</td>}
                                                                    {incomeTableCols.ngayTt && <td className="p-3 text-center">
                                                                        <div className="flex flex-col items-center gap-1 font-bold">
                                                                            {i._phaseReals && i._phaseReals.length > 0 
                                                                                ? (() => {
                                                                                    const dateMap = {};
                                                                                    i._phaseReals.forEach(r => {
                                                                                    const dt = formatDateVN(r.date);
                                                                                    let actAmt = 0;
                                                                                    let dedAmt = 0;
                                                                                    if (r.note) {
                                                                                        try {
                                                                                            const parsed = JSON.parse(r.note);
                                                                                            if (parsed && typeof parsed === 'object') {
                                                                                                actAmt = Number(parsed.actual_received_amount) || 0;
                                                                                                dedAmt = Number(parsed.deduction_amount) || 0;
                                                                                            }
                                                                                        } catch(e) {}
                                                                                    }
                                                                                    if (dt) {
                                                                                        if (!dateMap[dt]) dateMap[dt] = { act: 0, ded: 0 };
                                                                                        dateMap[dt].act += actAmt;
                                                                                        dateMap[dt].ded += dedAmt;
                                                                                    }
                                                                                    });
                                                                                    return Object.entries(dateMap).map(([dt, totals], idx) => {
                                                                                        const hasAct = totals.act > 0;
                                                                                        const hasDed = totals.ded > 0;
                                                                                        let colorClass = 'text-emerald-600';
                                                                                        if (hasDed && !hasAct) colorClass = 'text-amber-500';
                                                                                        else if (hasAct && !hasDed) colorClass = 'text-blue-600';
                                                                                        
                                                                                        return (
                                                                                            <div key={idx} className={`flex flex-col items-center ${colorClass}`}>
                                                                                                <span>{dt}</span>
                                                                                                <span className="text-[10px] opacity-80">({formatCurrency(totals.act)})</span>
                                                                                            </div>
                                                                                        );
                                                                                    });
                                                                                })()
                                                                                : '-'
                                                                            }
                                                                        </div>
                                                                    </td>}
                                                                    {incomeTableCols.dot && <td className="p-3 font-bold text-slate-700 text-center">{i.phase}</td>}
                                                                    {incomeTableCols.soHd && <td className="p-3 font-bold text-slate-600 text-center">{(() => {
                                                                        if (i._isRealOnly) return '-';
                                                                        if (i._combinedInvoiceNo) return i._combinedInvoiceNo;
                                                                        if (i.invoice_no) return i.invoice_no;
                                                                        if (i.note) {
                                                                            try {
                                                                                const parsed = JSON.parse(i.note);
                                                                                if (parsed && typeof parsed === 'object' && parsed.invoice_no) return parsed.invoice_no;
                                                                            } catch(e) {}
                                                                        }
                                                                        return '-';
                                                                    })()}</td>}
                                                                    {incomeTableCols.truocThue && <td className="p-3 text-right font-black text-slate-600">{i._isRealOnly ? '-' : formatCurrency(i.amount)}</td>}
                                                                    {incomeTableCols.vat && <td className="p-3 text-right font-black text-slate-500">{i._isRealOnly ? '-' : formatCurrency(i.vat_amount || 0)}</td>}
                                                                    {incomeTableCols.sauThue && <td className="p-3 text-right font-black text-blue-600">{i._isRealOnly ? '-' : formatCurrency(i.post_tax_amount || i.amount)}</td>}
                                                                    {incomeTableCols.thucNhanHstt && <td className="p-3 text-right font-black text-emerald-600">
                                                                        {(() => {
                                                                            if (i._virtualHstt) return formatCurrency(i._virtualHstt);
                                                                            const phaseLowerH = (i.phase || '').toLowerCase();
                                                                            if (phaseLowerH.includes('gtbl') && gtblVal > 0) return formatCurrency(gtblVal);
                                                                            if (phaseLowerH.includes('quy\u1ebft to\u00e1n') && settlementVal > 0) return formatCurrency(settlementVal);
                                                                            if (i._isRealOnly) return '-';
                                                                            let hstt = 0;
                                                                            let isOffset = false;
                                                                            if (i.note) {
                                                                                try {
                                                                                    const parsed = JSON.parse(i.note);
                                                                                    if (parsed && typeof parsed === 'object') {
                                                                                        isOffset = !!parsed.is_offset;
                                                                                        if (parsed.actual_received_amount) {
                                                                                            hstt = Number(parsed.actual_received_amount);
                                                                                        }
                                                                                    }
                                                                                } catch(e) {}
                                                                            }
                                                                            if (isOffset) return '0';
                                                                            return hstt > 0 ? formatCurrency(hstt) : '-';
                                                                        })()}
                                                                    </td>}
                                                                    {incomeTableCols.canTru && <td className="p-3 text-right font-black text-amber-600">
                                                                        {(() => {
                                                                            let deduction = 0;
                                                                            const realRows = i._phaseReals || allowedIncomes.filter(inc => inc.project_name === selectedProject && inc.phase === i.phase && getIncomeType(inc) === 'INCOME_REAL');
                                                                            deduction = realRows.reduce((acc, inc) => {
                                                                                let val = 0;
                                                                                if (inc.note) {
                                                                                    try {
                                                                                        const parsed = JSON.parse(inc.note);
                                                                                        if (parsed && typeof parsed === 'object' && parsed.deduction_amount) {
                                                                                            val = Number(parsed.deduction_amount);
                                                                                        }
                                                                                    } catch(e) {}
                                                                                }
                                                                                return acc + val;
                                                                            }, 0);
                                                                            return deduction > 0 ? formatCurrency(deduction) : '-';
                                                                        })()}
                                                                    </td>}
                                                                    {(() => {
                                                                            // Bug 2 fix: Lấy HSTT duy nhất cho đợt này
                                                                            let expected = 0;
                                                                            const phaseInvoices = i._allPhaseInvoices || [i];
                                                                            const sortedInvs = [...phaseInvoices].sort((a, b) => new Date(b.date || 0) - new Date(a.date || 0));
                                                                            for (const inv of sortedInvs) {
                                                                                if (inv.note) {
                                                                                    try {
                                                                                        const parsed = JSON.parse(inv.note);
                                                                                        if (parsed && typeof parsed === 'object') {
                                                                                            if (parsed.is_offset) {
                                                                                                expected = 0;
                                                                                                break;
                                                                                            }
                                                                                            if ('actual_received_amount' in parsed) {
                                                                                                expected = Number(parsed.actual_received_amount) || 0;
                                                                                                break;
                                                                                            }
                                                                                        }
                                                                                    } catch(e) {}
                                                                                }
                                                                            }
                                                                            
                                                                            if (expected === 0 && (i.phase === 'Tạm ứng' || i.phase?.toLowerCase() === 'tạm ứng')) {
                                                                                const proj = allowedProjects.find(p => p.name === selectedProject);
                                                                                expected = Number(proj?.advance_value) || 0;
                                                                            }
                                                                            
                                                                            const realRows = i._phaseReals || allowedIncomes.filter(inc => inc.project_name === selectedProject && inc.phase === i.phase && getIncomeType(inc) === 'INCOME_REAL');
                                                                            const actualCash = realRows.reduce((sum, inc) => {
                                                                                let val = 0;
                                                                                if (inc.note) {
                                                                                    try {
                                                                                        const parsed = JSON.parse(inc.note);
                                                                                        if (parsed && typeof parsed === 'object') {
                                                                                            val = Number(parsed.actual_received_amount) || 0;
                                                                                        }
                                                                                    } catch(e) {}
                                                                                }
                                                                                return sum + val;
                                                                            }, 0);
                                                                            
                                                                            const actual = realRows.reduce((sum, inc) => {
                                                                                let val = 0;
                                                                                if (inc.note) {
                                                                                    try {
                                                                                        const parsed = JSON.parse(inc.note);
                                                                                        if (parsed && typeof parsed === 'object') {
                                                                                            const act = Number(parsed.actual_received_amount) || 0;
                                                                                            const ded = Number(parsed.deduction_amount) || 0;
                                                                                            val = act + ded;
                                                                                        }
                                                                                    } catch(e) {}
                                                                                }
                                                                                return sum + val;
                                                                            }, 0);
                                                                            
                                                                            const percentage = expected > 0 ? Math.min(100, Math.max(0, (actual / expected) * 100)) : 100;
                                                                            const isFull = expected === 0 || actual >= expected;
                                                                            
                                                                            const isFullCash = expected === 0 || actualCash >= expected;
                                                                            
                                                                            return (
                                                                                <>
                                                                                    {incomeTableCols.thucNhanThucTe && <td className="p-3 text-center">
                                                                                        <div className={`w-full min-w-[100px] h-7 rounded-lg flex items-center justify-center text-[11px] font-black tracking-wide ${actualCash > 0 ? (isFullCash ? 'bg-emerald-500 text-white shadow-sm' : 'bg-amber-400 text-white shadow-sm') : 'bg-slate-100 text-slate-400 border border-slate-200 shadow-inner'}`}>
                                                                                            {actualCash > 0 ? formatCurrency(actualCash) : '-'}
                                                                                        </div>
                                                                                    </td>}
                                                                                    {incomeTableCols.thucNhanGomCanTru && <td className="p-3 text-center">
                                                                                        <div className="relative w-full min-w-[120px] h-7 bg-slate-100 rounded-lg overflow-hidden border border-slate-200 shadow-inner">
                                                                                            <div 
                                                                                                className={`absolute top-0 left-0 h-full transition-all duration-500 ${isFull ? 'bg-emerald-500' : 'bg-amber-400'}`}
                                                                                                style={{ width: `${percentage}%` }}
                                                                                            ></div>
                                                                                            <div className="absolute inset-0 flex items-center justify-center text-[11px] font-black tracking-wide text-slate-800 drop-shadow-[0_1px_1px_rgba(255,255,255,0.9)] z-10">
                                                                                                {formatCurrency(actual)} / {expected > 0 ? formatCurrency(expected) : '0'}
                                                                                            </div>
                                                                                        </div>
                                                                                    </td>}
                                                                                </>
                                                                            );
                                                                        })()}
                                                                    {(canManageSystem || role === 'ADMIN') && (
                                                                        <td className="p-3 text-center">
                                                                            <div className="flex items-center justify-center gap-2">
                                                                                <button onClick={() => handleEditTransaction(i)} className="text-blue-500 hover:bg-blue-50 p-1.5 rounded transition" title="Sửa">
                                                                                    <Edit3 size={16} />
                                                                                </button>
                                                                                <button onClick={() => {
                                                                                    setConfirmModal({
                                                                                        isOpen: true,
                                                                                        message: 'Bạn có chắc chắn muốn chuyển khoản này vào thùng rác?',
                                                                                        onConfirm: () => {
                                                                                            handleDeleteIncome(i.id);
                                                                                            setConfirmModal({ isOpen: false, message: '', onConfirm: null });
                                                                                        }
                                                                                    });
                                                                                }} className="text-red-500 hover:bg-red-50 p-1.5 rounded transition" title="Xóa">
                                                                                    <Trash2 size={16} />
                                                                                </button>
                                                                            </div>
                                                                        </td>
                                                                    )}
                                                                </tr>
                                                            ))}
                                                            <tr className="bg-slate-200 font-bold border-t-2 border-slate-300">
                                                                {incomeTableCols.ngayHd && <td className="p-3 text-slate-800 font-bold">TỔNG CỘNG</td>}
                                                                {incomeTableCols.ngayTt && !incomeTableCols.ngayHd && <td className="p-3 text-slate-800 font-bold">TỔNG CỘNG</td>}
                                                                {incomeTableCols.dot && !incomeTableCols.ngayHd && !incomeTableCols.ngayTt && <td className="p-3 text-slate-800 font-bold">TỔNG CỘNG</td>}
                                                                {incomeTableCols.soHd && !incomeTableCols.ngayHd && !incomeTableCols.ngayTt && !incomeTableCols.dot && <td className="p-3 text-slate-800 font-bold">TỔNG CỘNG</td>}
                                                                
                                                                {incomeTableCols.ngayTt && incomeTableCols.ngayHd && <td className="p-3"></td>}
                                                                {incomeTableCols.dot && (incomeTableCols.ngayHd || incomeTableCols.ngayTt) && <td className="p-3"></td>}
                                                                {incomeTableCols.soHd && (incomeTableCols.ngayHd || incomeTableCols.ngayTt || incomeTableCols.dot) && <td className="p-3"></td>}

                                                                {incomeTableCols.truocThue && <td className="p-3 text-right text-slate-800">{formatCurrency(totalTruocThue)}</td>}
                                                                {incomeTableCols.vat && <td className="p-3 text-right text-slate-800">{formatCurrency(totalVat)}</td>}
                                                                {incomeTableCols.sauThue && <td className="p-3 text-right text-blue-700">{formatCurrency(totalSauThue)}</td>}
                                                                {incomeTableCols.thucNhanHstt && <td className="p-3 text-right text-emerald-700">{totalHstt > 0 ? formatCurrency(totalHstt) : '-'}</td>}
                                                                {incomeTableCols.canTru && <td className="p-3 text-right text-amber-700">{totalDeduction > 0 ? formatCurrency(totalDeduction) : '-'}</td>}
                                                                {incomeTableCols.thucNhanThucTe && <td className="p-3 text-center">
                                                                    <div className={`w-full h-7 rounded-lg flex items-center justify-center text-[11px] font-black tracking-wide ${totalRealCash > 0 ? 'bg-emerald-500 text-white shadow-sm' : 'bg-slate-100 text-slate-400 border border-slate-200'}`}>
                                                                        {totalRealCash > 0 ? formatCurrency(totalRealCash) : '-'}
                                                                    </div>
                                                                </td>}
                                                                {incomeTableCols.thucNhanGomCanTru && <td className="p-3 text-center">
                                                                    <div className="font-black text-blue-800">{formatCurrency(totalReal)} / {formatCurrency(totalExpected)}</div>
                                                                    <div className="text-[10px] text-slate-500 uppercase">{totalExpected > 0 ? ((totalReal/totalExpected)*100).toFixed(1) : 0}% Tiến độ</div>
                                                                </td>}
                                                                {(canManageSystem || role === 'ADMIN') && <td className="p-3"></td>}
                                                            </tr>
                                                        </>
                                                    );
                                                })()}
                                            </tbody>
                                        </table>
                                    </div>
                                </div>

                                <div className="mb-4">
                                    <h3 className="text-xl font-bold text-slate-800 px-2 border-l-4 border-slate-800">Chi tiết Chi</h3>
                                </div>
                                <HistoryTable transactions={transactions} selectedProject={selectedProject} projects={allowedProjects} handleEdit={handleEditTransaction} handleDelete={handleDeleteTransaction} handleDeleteAll={handleDeleteAllTransactions} canDelete={canManageSystem} isAdmin={role === 'ADMIN'} setIsPasting={setIsPasting} handleCopyTable={handleCopyTable} exportTableToExcel={exportTableToExcel} highlightedReqId={highlightedReqId} setHighlightedReqId={setHighlightedReqId} onRequestDelete={handleRequestDeleteTransaction} deleteRequests={deleteRequests} dnttList={dnttList} isReadOnly={isKeToanThue} onOpenDntt={role === 'ADMIN' ? handleOpenDnttFromHistory : undefined} />
                            </>
                        )}
                        {currentUser?.canViewFinance === false && (
                            <div className="bg-white p-8 rounded-2xl shadow-sm border border-slate-200 text-center text-slate-500">
                                <AlertCircle className="mx-auto text-slate-400 mb-3" size={32} />
                                <p className="font-bold">Bạn không có quyền xem số liệu Thu - Chi của công trình này.</p>
                            </div>
                        )}
                    </div>
                )}

                {activeTab === 'users' && (
                    <div className="animate-in fade-in duration-500 w-full px-4 lg:px-8">
                        <header className="mb-6 flex justify-between items-center">
                            <div>
                                <h2 className="text-2xl font-bold text-slate-800">Quản lý Nhân viên</h2>
                                <p className="text-slate-500 text-sm mt-1">Thêm hoặc xóa tài khoản truy cập hệ thống.</p>
                            </div>
                            {userManagementSubTab === 'list' && (
                                <button onClick={() => setUserModal({ isOpen: true, user: null })} className="bg-indigo-600 text-white px-4 py-2 rounded-xl font-bold hover:bg-indigo-700 transition flex items-center gap-2">
                                    <Plus size={18} /> Thêm nhân viên
                                </button>
                            )}
                        </header>
                        <div className="mb-6 flex flex-wrap gap-3 rounded-3xl border border-slate-200 bg-white p-2 shadow-sm">
                            <button
                                type="button"
                                onClick={() => setUserManagementSubTab('list')}
                                className={`rounded-2xl px-4 py-2 text-sm font-black transition ${userManagementSubTab === 'list' ? 'bg-indigo-600 text-white shadow-lg shadow-indigo-600/20' : 'text-slate-600 hover:bg-slate-100'}`}
                            >
                                Danh sách nhân viên
                            </button>
                            <button
                                type="button"
                                onClick={() => setUserManagementSubTab('activity')}
                                className={`rounded-2xl px-4 py-2 text-sm font-black transition ${userManagementSubTab === 'activity' ? 'bg-slate-900 text-white shadow-lg shadow-slate-900/20' : 'text-slate-600 hover:bg-slate-100'}`}
                            >
                                Lịch sử hoạt động
                            </button>
                        </div>
                        
                        {userManagementSubTab === 'activity' ? (
                            <UserActivityTimeline activityLogs={activityLogs} usersList={usersList} />
                        ) : (
                            <>
                        <div className="bg-white p-4 rounded-3xl shadow-sm border border-slate-200 mb-6 flex flex-col md:flex-row gap-4">
                            <div className="flex-1 relative">
                                <Search className="absolute left-4 top-3.5 text-slate-400" size={18} />
                                <input 
                                    type="text"
                                    placeholder="Tìm kiếm nhân viên (tên, tài khoản, số điện thoại, chức vụ)..."
                                    value={userSearchTerm}
                                    onChange={(e) => setUserSearchTerm(e.target.value)}
                                    className="w-full bg-slate-50 border-2 border-slate-100 rounded-2xl pl-12 pr-4 py-3 text-sm font-bold outline-none focus:border-indigo-500 focus:bg-white transition"
                                />
                            </div>
                        </div>

                        <div className="bg-white rounded-2xl shadow-sm border border-slate-200 overflow-hidden">
                            <div className="overflow-x-auto">
                                <table className="w-full text-left min-w-[800px]">
                                    <thead className="bg-slate-50 border-b">
                                        <tr>
                                            <th className="px-3 py-2 text-sm font-bold text-slate-700">Tên nhân viên</th>
                                            <th className="px-3 py-2 text-sm font-bold text-slate-700">Tài khoản</th>
                                            <th className="px-3 py-2 text-sm font-bold text-slate-700">Số ĐT</th>
                                            <th className="px-3 py-2 text-sm font-bold text-slate-700">Chức vụ (Role)</th>
                                            <th className="px-3 py-2 text-sm font-bold text-slate-700">Trạng thái</th>
                                            <th className="px-3 py-2 text-sm font-bold text-slate-700">IP Đăng nhập</th>
                                            <th className="px-3 py-2 text-sm font-bold text-slate-700">Lịch sử IP (Gần đây)</th>
                                            <th className="px-3 py-2 text-sm font-bold text-slate-700 text-center">Chữ ký</th>
                                            <th className="px-3 py-2 text-sm font-bold text-slate-700 text-right">Thao tác</th>
                                        </tr>
                                    </thead>
                                    <tbody>
                                    {filteredUsers.length === 0 ? (
                                        <tr>
                                            <td colSpan="7" className="p-8 text-center text-slate-500">Không tìm thấy nhân viên phù hợp.</td>
                                        </tr>
                                    ) : (
                                        filteredUsers.map(u => (
                                            <tr key={u.id} className="border-b odd:bg-white even:bg-slate-50/80 hover:bg-indigo-50/50 transition-colors">
                                                <td className="px-3 py-2 text-sm font-bold text-slate-900">{u.name}</td>
                                                <td className="px-3 py-2 text-sm font-mono text-blue-600">@{u.username}</td>
                                                <td className="px-3 py-2 text-sm font-mono text-slate-500">{u.phone || '---'}</td>
                                                <td className="px-3 py-2 text-sm"><span className={`px-2 py-1 rounded text-[11px] font-bold uppercase ${ROLE_COLORS[u.role?.toUpperCase()] || 'bg-slate-100 text-slate-700'}`}>{u.role}</span></td>
                                                <td className="px-3 py-2 text-sm">
                                                    <div className="flex flex-col gap-2">
                                                        {u.isLocked ? (
                                                            <span className="flex items-center gap-1 text-red-500 font-bold"><AlertCircle size={14}/> Bị khóa</span>
                                                        ) : (
                                                            <span className="flex items-center gap-1 text-green-600 font-bold"><CheckCircle2 size={14}/> Đang hoạt động</span>
                                                        )}
                                                        {u.last_online && (new Date() - new Date(u.last_online) < 1800000) ? (
                                                            <span className="flex items-center gap-1 text-blue-600 text-xs font-bold"><span className="w-2 h-2 rounded-full bg-blue-600 animate-pulse"></span> Online</span>
                                                        ) : (
                                                            <span className="flex items-center gap-1 text-slate-500 text-xs font-medium"><span className="w-2 h-2 rounded-full bg-slate-400"></span> Offline {u.last_online ? `(${new Date(u.last_online).toLocaleString('vi-VN')})` : ''}</span>
                                                        )}
                                                        {['CHT', 'CHỈ HUY TRƯỞNG', 'GS', 'GIÁM SÁT'].includes(u.role?.toUpperCase()) && (
                                                            <label className="flex items-center cursor-pointer group">
                                                                <div className="relative">
                                                                    <input type="checkbox" className="sr-only" checked={u.canViewFinance !== false} onChange={async () => {
                                                                        const newValue = u.canViewFinance === false;
                                                                        try {
                                                                            await supabase.from('users').update({ can_view_finance: newValue }).eq('id', u.id);
                                                                        } catch(e) {}
                                                                        setUsersList(usersList.map(x => x.id === u.id ? { ...x, canViewFinance: newValue } : x));
                                                                        showToast('Đã cập nhật quyền xem Thu - Chi!');
                                                                    }} />
                                                                    <div className={`block w-8 h-5 rounded-full transition ${u.canViewFinance !== false ? 'bg-blue-500' : 'bg-slate-300'}`}></div>
                                                                    <div className={`dot absolute left-1 top-1 bg-white w-3 h-3 rounded-full transition ${u.canViewFinance !== false ? 'transform translate-x-3' : ''}`}></div>
                                                                </div>
                                                                <span className="ml-2 text-[10px] font-bold uppercase text-slate-500 group-hover:text-blue-600 transition">Xem Thu-Chi</span>
                                                            </label>
                                                        )}
                                                    </div>
                                                </td>
                                                <td className="px-3 py-2 text-sm max-w-[150px] truncate">
                                                    <span className="font-mono text-[11px] text-slate-600 bg-slate-100 px-1.5 py-0.5 rounded" title={systemConfig?.allowed_ips?.[u.username] || 'Chưa khóa'}>
                                                        {systemConfig?.allowed_ips?.[u.username] || 'Chưa khóa'}
                                                    </span>
                                                </td>
                                                <td className="px-3 py-2 text-sm max-w-[180px] truncate" title={(systemConfig?.ip_history?.[u.username] || []).join(', ')}>
                                                    {(systemConfig?.ip_history?.[u.username] || []).length > 0 ? (
                                                        <div className="flex flex-col gap-1">
                                                            {(systemConfig?.ip_history?.[u.username] || []).slice().reverse().slice(0, 3).map((ip, i) => (
                                                                <span key={i} className="font-mono text-[10px] text-slate-500 bg-white border border-slate-200 px-1 py-0.5 rounded shadow-sm">{ip}</span>
                                                            ))}
                                                            {(systemConfig?.ip_history?.[u.username] || []).length > 3 && (
                                                                <span className="text-[10px] text-slate-400 italic">...và {(systemConfig?.ip_history?.[u.username] || []).length - 3} IP khác</span>
                                                            )}
                                                        </div>
                                                    ) : (
                                                        <span className="text-[11px] text-slate-400 italic">Chưa có</span>
                                                    )}
                                                </td>
                                                <td className="px-3 py-2 text-sm text-center relative group">
                                                    {u.signature_url ? (
                                                        <img src={u.signature_url} className="h-8 max-w-[80px] object-contain mx-auto rounded bg-white p-1 border shadow-sm" alt="Chữ ký" />
                                                    ) : (
                                                        <span className="text-xs text-slate-400 group-hover:text-indigo-600 transition">Chưa có</span>
                                                    )}
                                                    <input 
                                                        type="file" 
                                                        accept="image/*" 
                                                        className="absolute inset-0 opacity-0 cursor-pointer w-full h-full"
                                                        title="Tải lên chữ ký"
                                                        onChange={(e) => handleUploadUserSignature(u.id, e.target.files[0])}
                                                    />
                                                </td>
                                                <td className="px-3 py-2 text-sm text-right flex justify-end gap-1">
                                                    {role === 'ADMIN' && (
                                                        <button onClick={() => setHistoryModal({ isOpen: true, user: u })} className="text-indigo-500 hover:text-indigo-700 p-1.5 hover:bg-indigo-50 rounded transition" title="Lịch sử làm việc">
                                                            <Clock size={16} />
                                                        </button>
                                                    )}
                                                    <button onClick={() => setUserModal({ isOpen: true, user: u })} className="text-amber-500 hover:text-amber-600 p-2 hover:bg-amber-50 rounded transition" title="Sửa thông tin">
                                                        <Edit3 size={16} />
                                                    </button>
                                                    <button onClick={() => setPasswordModal({ isOpen: true, user: u })} className="text-indigo-400 hover:text-indigo-600 p-2 hover:bg-indigo-50 rounded transition" title="Đổi mật khẩu">
                                                        <Key size={16} />
                                                    </button>
                                                    <button onClick={async () => {
                                                        if(u.username === 'admin') return alert('Không thể khóa Admin gốc!');
                                                        const newStatus = !u.isLocked;
                                                        try {
                                                            await supabase.from('users').update({ is_locked: newStatus }).eq('id', u.id);
                                                        } catch(e) {}
                                                        setUsersList(usersList.map(x => x.id === u.id ? { ...x, isLocked: newStatus } : x));
                                                        showToast(newStatus ? 'Đã khóa tài khoản!' : 'Đã mở khóa tài khoản!');
                                                        try { logActivity(newStatus ? 'Khóa' : 'Mở khóa', 'Hệ thống', `${newStatus ? 'Khóa' : 'Mở khóa'} tài khoản nhân viên: ${u.username}`); } catch(e){}
                                                    }} className={`p-2 rounded transition ${u.isLocked ? 'text-emerald-500 hover:bg-emerald-50 hover:text-emerald-600' : 'text-orange-500 hover:bg-orange-50 hover:text-orange-600'}`} title={u.isLocked ? "Mở khóa tài khoản" : "Khóa khẩn cấp"}>
                                                        {u.isLocked ? <Unlock size={16} /> : <Lock size={16} />}
                                                    </button>
                                                    <button onClick={() => {
                                                        if(u.username === 'admin') return alert('Không thể xóa Admin gốc!');
                                                        setConfirmModal({
                                                            isOpen: true,
                                                            message: `Bạn có chắc chắn muốn chuyển tài khoản ${u.username} vào thùng rác?`,
                                                            onConfirm: async () => {
                                                                try {
                                                                    await moveToTrash('users', 'id', u.id);
                                                                    await supabase.from('users').delete().eq('id', u.id);
                                                                } catch(e) {}
                                                                setUsersList(usersList.filter(x => x.id !== u.id));
                                                                showToast('Đã chuyển tài khoản vào thùng rác!');
                                                                logActivity('Xóa', 'Hệ thống', `Xóa tài khoản nhân viên: ${u.username}`);
                                                                setConfirmModal({ isOpen: false, message: '', onConfirm: null });
                                                            }
                                                        });
                                                    }} className="text-red-400 hover:text-red-600 p-2 hover:bg-red-50 rounded transition" title="Xóa tài khoản">
                                                        <Trash2 size={16} />
                                                    </button>
                                                </td>
                                            </tr>
                                        ))
                                    )}
                                    </tbody>
                                </table>
                            </div>
                        </div>
                            </>
                        )}
                    </div>
                )}

                {activeTab === 'delete-approvals' && role === 'ADMIN' && (
                    <DeleteApprovals
                        deleteRequests={deleteRequests}
                        onApprove={handleApproveDeleteRequest}
                        onReject={handleRejectDeleteRequest}
                        isLoading={isLoading}
                        onNavigateToHistoryWithId={handleNavigateToHistoryWithId}
                    />
                )}

                {activeTab === 'trash' && role === 'ADMIN' && (
                    <Trash 
                        onRestore={() => fetchData()}
                        isLoading={isLoading}
                        setIsLoading={setIsLoading}
                        showToast={showToast}
                        adminPassword={usersList?.find(u => u.role?.toUpperCase() === 'ADMIN' || u.username?.toLowerCase() === 'admin')?.password || '123456'}
                    />
                )}
            </main>
            <ExcelImportModal 
                isOpen={isPasting}
                onClose={() => setIsPasting(false)}
                onConfirm={handleConfirmImport}
                projectName={selectedProject}
                parseVietnameseNumber={parseVietnameseNumber}
                parseDateVN={parseDateVN}
            />

            <ConfirmModal 
                isOpen={confirmModal.isOpen} 
                message={confirmModal.message} 
                onConfirm={confirmModal.onConfirm} 
                onCancel={() => setConfirmModal({ isOpen: false, message: '', onConfirm: null })} 
                type={confirmModal.type}
                title={confirmModal.title}
                requirePassword={confirmModal.requirePassword}
                requireReason={confirmModal.requireReason}
                reasonLabel={confirmModal.reasonLabel}
                reasonPlaceholder={confirmModal.reasonPlaceholder}
                confirmText={confirmModal.confirmText}
            />

            <UserModal
                isOpen={userModal.isOpen}
                user={userModal.user}
                usersList={usersList}
                systemConfig={systemConfig}
                onClearIp={async (username) => {
                    if (!systemConfig.allowed_ips || !systemConfig.allowed_ips[username]) {
                        showToast('Tài khoản này chưa bị khóa IP nào.');
                        return;
                    }
                    const newAllowedIps = { ...systemConfig.allowed_ips };
                    delete newAllowedIps[username];
                    const newConfig = { ...systemConfig, allowed_ips: newAllowedIps };
                    await handleSaveSystemConfig(newConfig);
                    showToast(`Đã xóa khóa IP cho tài khoản ${username}.`);
                }}
                onClose={() => setUserModal({ isOpen: false, user: null })}
                onSave={async (data) => {
                    if (userModal.user) {
                        try {
                            await supabase.from('users').update({
                                name: data.name,
                                username: data.username,
                                password: data.password,
                                role: data.role,
                                phone: data.phone
                            }).eq('id', userModal.user.id);
                        } catch(e) {}
                        
                        const newAllowedIps = { ...(systemConfig.allowed_ips || {}) };
                        if (data.allowed_ips) {
                            newAllowedIps[data.username] = data.allowed_ips;
                        } else {
                            delete newAllowedIps[data.username];
                        }
                        const newConfig = { ...systemConfig, allowed_ips: newAllowedIps };
                        await handleSaveSystemConfig(newConfig);

                        setUsersList(usersList.map(x => x.id === userModal.user.id ? { ...x, ...data } : x));
                        showToast('Đã cập nhật thông tin nhân viên!');
                        logActivity('Sửa', 'Hệ thống', `Cập nhật thông tin nhân viên: ${data.username}`);
                    } else {
                        const newId = 'u' + Date.now();
                        try {
                            await supabase.from('users').insert([{
                                id: newId,
                                name: data.name,
                                username: data.username,
                                password: data.password,
                                role: data.role,
                                phone: data.phone,
                                is_locked: false,
                                can_view_finance: true
                            }]);
                        } catch(e) {}
                        setUsersList([...usersList, { id: newId, ...data, isLocked: false, canViewFinance: true }]);
                        showToast('Đã thêm nhân viên mới!');
                        logActivity('Thêm', 'Hệ thống', `Tạo tài khoản nhân viên: ${data.username}`);

                        if (data.allowed_ips) {
                            const newConfig = { 
                                ...systemConfig, 
                                allowed_ips: { 
                                    ...(systemConfig.allowed_ips || {}), 
                                    [data.username]: data.allowed_ips 
                                } 
                            };
                            await handleSaveSystemConfig(newConfig);
                        }
                    }
                    setUserModal({ isOpen: false, user: null });
                }}
            />
            <ChangePasswordModal 
                isOpen={passwordModal.isOpen} 
                user={passwordModal.user} 
                onClose={() => setPasswordModal({ isOpen: false, user: null })} 
                onSave={async (newPass) => {
                    try {
                        await supabase.from('users').update({ password: newPass }).eq('id', passwordModal.user.id);
                    } catch(e) {}
                    setUsersList(usersList.map(u => u.id === passwordModal.user.id ? { ...u, password: newPass } : u));
                    showToast('Đã cập nhật mật khẩu thành công!');
                    logActivity('Sửa', 'Hệ thống', `Đổi mật khẩu tài khoản: ${passwordModal.user.username}`);
                    setPasswordModal({ isOpen: false, user: null });
                }} 
            />
            <SystemConfigModal 
                isOpen={isSystemConfigModalOpen} 
                onClose={() => setIsSystemConfigModalOpen(false)} 
                currentConfig={systemConfig} 
                onSave={handleSaveSystemConfig} 
            />
            <UserWorkHistoryModal
                isOpen={historyModal.isOpen}
                onClose={() => setHistoryModal({ isOpen: false, user: null })}
                user={historyModal.user}
                activityLogs={activityLogs}
            />
            <SignatureScannerModal
                isOpen={isSignatureScannerOpen}
                onClose={() => setIsSignatureScannerOpen(false)}
                onSave={handleSaveSignature}
                currentSignature={currentUser?.signature_url}
            />
        </div>
    );
}
 
