'use client';

import React, { useState, useEffect, useMemo, useRef } from 'react';
import { createPortal } from 'react-dom';
import { FileSignature, CheckCircle2, Clock, XCircle, DollarSign, Coins, User, FileText, Send, Check, X, Trash2, Tag, Archive, AlertCircle, Search, Printer, RotateCcw, Plus, Calendar, Paperclip, ExternalLink, Edit3 } from 'lucide-react';
import { formatCurrency, docSoTiengViet, formatDateVN, formatDateTimeVN, EXPENSE_CATEGORIES, parseVietnameseNumber } from '@/lib/utils';
import { supabase } from '@/lib/supabase';
import ConfirmModal from './ConfirmModal';
import ErrorBoundary from './ErrorBoundary';
import ExplanationDocViewer from './ExplanationDocViewer';

const BANK_OPTIONS = [
    { value: 'VCB', label: 'VCB - Vietcombank' },
    { value: 'TCB', label: 'TCB - Techcombank' },
    { value: 'MB', label: 'MB - MBBank' },
    { value: 'BIDV', label: 'BIDV - BIDV' },
    { value: 'ICB', label: 'ICB - VietinBank' },
    { value: 'VPB', label: 'VPB - VPBank' },
    { value: 'ACB', label: 'ACB - ACB' },
    { value: 'STB', label: 'STB - Sacombank' },
    { value: 'TPB', label: 'TPB - TPBank' },
    { value: 'VIB', label: 'VIB - VIB' },
    { value: 'HDB', label: 'HDB - HDBank' },
    { value: 'SHB', label: 'SHB - SHB' },
    { value: 'EIB', label: 'EIB - Eximbank' },
    { value: 'MSB', label: 'MSB - MSB' },
    { value: 'OCB', label: 'OCB - OCB' },
    { value: 'ABB', label: 'ABB - ABBank' },
    { value: 'VBA', label: 'VBA - Agribank' },
    { value: 'LPB', label: 'LPB - LPBank' },
    { value: 'NAB', label: 'NAB - Nam A Bank' },
    { value: 'KLB', label: 'KLB - Kienlongbank' },
    { value: 'BVB', label: 'BVB - BaoViet Bank' }
];

const getTransferContent = (data) => {
    if (!data || typeof data !== 'object') return '';
    let content = String(data.project || '');
    if (data.docType === 'DNTUCH' || data.docType === 'TTL') {
        return content + ' [CH]';
    }
    const maChiList = Array.from(new Set((Array.isArray(data.items) ? data.items : []).map(i => i?.maChi).filter(Boolean)));
    
    if (maChiList.includes('[TĐ]')) {
        let accountName = String(data.bankAccountName || '');
        if (!accountName && Array.isArray(data.items) && data.items.length > 0) {
            accountName = String(data.items[0]?.bankAccountName || '');
        }
        if (accountName) {
            return `${content} ${accountName}`.trim();
        }
    }

    if (maChiList.length > 0) {
        content += ' - ' + maChiList.join(' ');
    } else {
        const firstItem = Array.isArray(data.items) && data.items.length > 0 ? data.items[0] : null;
        const firstContent = typeof firstItem?.content === 'string' ? firstItem.content : (typeof firstItem?.name === 'string' ? firstItem.name : '');
        content += ' - ' + (firstContent || String(data.docType || 'DNTT'));
    }
    return content.trim();
};

const getBankCodeForQR = (bankFullName) => {
    if (!bankFullName) return '';
    const str = String(bankFullName || '');
    const match = str.match(/^([A-Z0-9]+)\s*-/i);
    if (match) return match[1];
    return str.trim().replace(/\s+/g, '');
};

const getDisplayBankName = (savedBankName) => {
    if (!savedBankName) return '-';
    if (typeof savedBankName === 'object') return '-';
    const opt = BANK_OPTIONS.find(b => b.value === savedBankName);
    return opt ? opt.label : String(savedBankName || '');
};

const getInvoiceFileKey = (file) => {
    if (!file) return '';
    return [file.name || '', file.size || 0, file.lastModified || 0].join('|');
};

const readInvoiceFile = (file) => new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = (event) => resolve({
        key: getInvoiceFileKey(file),
        name: file.name,
        url: event.target.result,
        type: file.type,
        size: file.size,
        lastModified: file.lastModified
    });
    reader.onerror = reject;
    reader.readAsDataURL(file);
});

const uploadExplanationFile = async (file, projectName) => {
    try {
        const originalName = file.name || 'giai_trinh.pdf';
        const dotIndex = originalName.lastIndexOf('.');
        const fileExt = dotIndex !== -1 ? originalName.slice(dotIndex + 1) : 'pdf';
        const baseName = dotIndex !== -1 ? originalName.slice(0, dotIndex) : originalName;
        const sanitizedName = baseName.replace(/[^a-zA-Z0-9.\-_]/g, '_');
        const sanitizedProject = (projectName || 'DNTT').replace(/[^a-zA-Z0-9.\-_]/g, '_');
        const fileName = `gt_${Date.now()}_${Math.random().toString(36).slice(2, 7)}_${sanitizedName}.${fileExt}`;
        const filePath = `${sanitizedProject}/giai_trinh/${fileName}`;

        const { error: uploadError } = await supabase.storage
            .from('invoices')
            .upload(filePath, file, { cacheControl: '3600', upsert: false });

        if (!uploadError) {
            const { data } = supabase.storage.from('invoices').getPublicUrl(filePath);
            if (data?.publicUrl) {
                return {
                    name: file.name,
                    url: data.publicUrl,
                    size: file.size,
                    type: file.type
                };
            }
        }
    } catch (err) {
        console.warn('Storage upload error, fallback to dataURL:', err);
    }

    const dataUrl = await new Promise((resolve) => {
        const reader = new FileReader();
        reader.onload = (e) => resolve(e.target.result);
        reader.readAsDataURL(file);
    });
    return {
        name: file.name,
        url: dataUrl,
        size: file.size,
        type: file.type
    };
};

const formatFileSize = (bytes) => {
    if (!bytes || bytes === 0) return '0 B';
    const k = 1024;
    const sizes = ['B', 'KB', 'MB', 'GB'];
    const i = Math.floor(Math.log(bytes) / Math.log(k));
    return parseFloat((bytes / Math.pow(k, i)).toFixed(1)) + ' ' + sizes[i];
};

const MaChiSelect = ({ value, onChange }) => {
    return (
        <select 
            value={value || ""} 
            onChange={(e) => onChange(e.target.value)}
            className="w-full outline-none bg-transparent cursor-pointer text-sm text-slate-700 py-1"
        >
            <option value="">Khác (Để trống)</option>
            <option value="[TVGS]">[TVGS] - Tư vấn</option>
            <option value="[CP]">[CP] - C.trình</option>
            <option value="[TRỌ]">[TRỌ] - Tiền trọ</option>
            <option value="[CH]">[CH] - Lương CH</option>
            <option value="[TĐ]">[TĐ] - Tạm ứng TĐ</option>
            <option value="[VTP]">[VTP] - Vật tư phụ</option>
            <option value="[TN]">[TN] - Thí nghiệm</option>
            <option value="[BD]">[BD] - Bồi Dưỡng</option>
            <option value="[VC]">[VC] - Vận chuyển</option>
        </select>
    );
};

export default function ApprovalWorkflow({ 
    activeTab,
    currentUser, 
    usersList,
    projects, 
    dnttList, 
    onAddDNTT, 
    onUpdateStatus,
    onAccountDNTT,
    onDeleteApproval,
    onAddDebt,
    isLoading,
    STATUSES,
    ROLES,
    systemConfig,
    onNavigateToProject,
    onNavigateToHistoryWithId,
    onUpdateDNTT,
    onUpdateLocalDNTT,
    deleteRequests = [],
    transactions = [],
    openPrintId = null,
    onPrintOpened,
    printOnly = false,   // chỉ hiện cửa sổ xem phiếu (dùng ở trang khác, vd Chi tiết công trình)
    onPrintClosed
}) {
    const [view, setView] = useState('list'); // 'list' hoặc 'create'
    const [editingId, setEditingId] = useState(null);

    useEffect(() => {
        setView('list');
    }, [activeTab]);
    const [filter, setFilter] = useState('active'); // 'active', 'paid', 'accounted'
    const [searchTerm, setSearchTerm] = useState('');
    const [distributeItem, setDistributeItem] = useState(null); // Phiếu đang được hạch toán

    // Tự động bù đắp (self-heal) nội dung lý do (reason) nếu gặp phiếu cũ bị thiếu TOAST mà không tải lại toàn trang
    const fetchedReasonIdsRef = React.useRef(new Set());
    useEffect(() => {
        const missingItems = (dnttList || []).filter(d => !d.reason && d.id && !fetchedReasonIdsRef.current.has(d.id));
        if (missingItems.length > 0) {
            missingItems.slice(0, 5).forEach(async (m) => {
                fetchedReasonIdsRef.current.add(m.id);
                try {
                    const { data } = await supabase.from('approval_requests').select('reason').eq('id', m.id).single();
                    if (data?.reason && onUpdateLocalDNTT) {
                        onUpdateLocalDNTT(m.id, { reason: data.reason });
                    }
                } catch(e) {}
            });
        }
    }, [dnttList, onUpdateLocalDNTT]);
    const [distributionData, setDistributionData] = useState([]); // Dữ liệu phân bổ chi tiết
    const [distributeOption, setDistributeOption] = useState('auto'); // 'auto' hoặc 'manual'
    const [formError, setFormError] = useState('');
    const [confirmModal, setConfirmModal] = useState({ isOpen: false, message: '', onConfirm: null });
    const [hachToanThanhToanStatus, setHachToanThanhToanStatus] = useState('CHƯA XONG');
    const [hachToanDate, setHachToanDate] = useState(new Date().toISOString().split('T')[0]);
    const [isUploadingExplanation, setIsUploadingExplanation] = useState(false);
    const [printItem, setPrintItem] = useState(null); // Phiếu đang xem in
    const [hidePrices, setHidePrices] = useState(false); // Ẩn đơn giá và thành tiền khi in đơn vật tư
    const [qrPaymentModal, setQrPaymentModal] = useState(null); // Phiếu đang chờ thanh toán qua QR
    const [activeQrIndex, setActiveQrIndex] = useState(null); // Index của người đang quét QR trong TTL
    const [qrTransferContent, setQrTransferContent] = useState('');
    
    const [dnttData, setDnttData] = useState({
        docType: 'DNTT',
        date: new Date().toISOString().split('T')[0],
        recipient: '',
        project: projects[0]?.name || '',
        items: [{ id: 1, maChi: '', content: '', amount: '', note: '' }],
        paymentMethod: 'chuyen_khoan',
        bankAccountName: '',
        bankAccountNumber: '',
        bankName: '',
        bankBranch: '',
        explanationFiles: []
    });

    const suggestedRecipients = useMemo(() => {
        if (!dnttData.project) return [];
        const recipientsSet = new Set();

        // 1. Lấy đối tượng từ danh sách giao dịch của công trình này
        if (transactions && transactions.length > 0) {
            transactions.forEach(t => {
                if (t.project_name === dnttData.project && t.recipient) {
                    const name = t.recipient.trim();
                    if (name) recipientsSet.add(name);
                }
            });
        }

        // 2. Lấy đối tượng từ các phiếu DNTT đã có của công trình này
        if (dnttList && dnttList.length > 0) {
            dnttList.forEach(d => {
                if (d.project_name === dnttData.project && d.recipient) {
                    const name = d.recipient.trim();
                    if (name) recipientsSet.add(name);
                }
            });
        }

        return Array.from(recipientsSet).sort((a, b) => a.localeCompare(b, 'vi'));
    }, [dnttData.project, transactions, dnttList]);

    const resetDnttForm = () => {
        setDnttData({
            docType: 'DNTT',
            date: new Date().toISOString().split('T')[0],
            recipient: '',
            project: projects[0]?.name || '',
            items: [{ id: Date.now(), maChi: '', content: '', amount: '', note: '', bankAccountName: '', bankAccountNumber: '', bankName: '' }],
            paymentMethod: 'chuyen_khoan',
            bankAccountName: '',
            bankAccountNumber: '',
            bankName: '',
            bankBranch: '',
            explanationFiles: []
        });
        setEditingId(null);
    };

    const handleDnttChange = (e) => {
        if (!e || !e.target) return;
        const { name, value } = e.target;
        setDnttData(prev => {
            const next = { ...prev, [name]: value };
            
            // Tự động điền thông tin tài khoản nếu chọn đối tượng đã từng nhập
            if (name === 'recipient' && value.trim()) {
                const targetName = value.trim().toLowerCase();
                
                // Tìm kiếm trong DNTT trước vì thường có đủ thông tin ngân hàng hơn
                const foundDntt = dnttList.find(d => 
                    d.recipient && d.recipient.trim().toLowerCase() === targetName &&
                    d.bankAccountNumber && d.bankAccountNumber.trim() !== ''
                );
                
                if (foundDntt) {
                    next.bankAccountName = foundDntt.bankAccountName || '';
                    next.bankAccountNumber = foundDntt.bankAccountNumber || '';
                    next.bankName = foundDntt.bankName || '';
                    next.bankBranch = foundDntt.bankBranch || '';
                } else {
                    // Tìm trong lịch sử giao dịch thực tế
                    const foundTrans = transactions.find(t => 
                        t.recipient && t.recipient.trim().toLowerCase() === targetName &&
                        t.account_number && t.account_number.trim() !== ''
                    );
                    if (foundTrans) {
                        next.bankAccountName = foundTrans.account_name || '';
                        next.bankAccountNumber = foundTrans.account_number || '';
                        next.bankName = foundTrans.bank_name || '';
                        next.bankBranch = '';
                    }
                }
            }
            return next;
        });
    };

    const handleDnttItemChange = (index, field, value) => { 
        const newItems = [...dnttData.items]; 
        newItems[index][field] = value; 
        
        // Auto-recalculate amount based on SL and ĐG in content if changed manually
        if (field === 'content' && typeof value === 'string') {
            const slMatch = value.match(/- SL:\s*([0-9.,]+)/i);
            const dgMatch = value.match(/-(?:\s*Đơn giá|\s*ĐG):\s*([0-9.,]+)/i);
            if (slMatch && dgMatch) {
                const sl = parseVietnameseNumber(slMatch[1]);
                const dg = parseVietnameseNumber(dgMatch[1]);
                if (sl > 0 && dg > 0) {
                    newItems[index].amount = sl * dg;
                }
            }
        }
        
        setDnttData({ ...dnttData, items: newItems }); 
    };
    
    const addDnttItem = () => { 
        setDnttData(prev => ({ ...prev, items: [...prev.items, { id: Date.now(), maChi: '', content: '', amount: '', note: '', bankAccountName: '', bankAccountNumber: '', bankName: '' }] })); 
    };
    
    const removeDnttItem = (index) => { 
        if (dnttData.items.length <= 1) return; 
        const newItems = dnttData.items.filter((_, i) => i !== index); 
        setDnttData(prev => ({ ...prev, items: newItems })); 
    };

    const handleExplanationFilesUpload = async (e) => {
        const files = Array.from(e.target.files || []);
        e.target.value = '';
        if (files.length === 0) return;

        setIsUploadingExplanation(true);
        try {
            const uploaded = await Promise.all(
                files.map(file => uploadExplanationFile(file, dnttData.project))
            );
            setDnttData(prev => ({
                ...prev,
                explanationFiles: [...(prev.explanationFiles || []), ...uploaded]
            }));
        } catch (err) {
            console.error('Error uploading explanation files:', err);
            setFormError('Lỗi khi tải file giải trình: ' + (err.message || ''));
        } finally {
            setIsUploadingExplanation(false);
        }
    };

    const handleRemoveExplanationFile = (index) => {
        setDnttData(prev => ({
            ...prev,
            explanationFiles: (prev.explanationFiles || []).filter((_, i) => i !== index)
        }));
    };

    const dnttTotalAmount = dnttData.items.reduce((sum, item) => sum + (parseFloat(item.amount) || 0), 0);

    const handleSubmit = async (e) => {
        if(e) e.preventDefault();
        setFormError('');

        // Lọc bỏ những dòng không có số tiền hoặc số tiền <= 0
        const activeItems = dnttData.items.filter(item => {
            const amountVal = parseFloat(item.amount);
            return !isNaN(amountVal) && amountVal > 0;
        });

        if (activeItems.length === 0) {
            return setFormError("Chưa nhập số tiền thanh toán hoặc danh sách trống!");
        }

        const finalTotalAmount = activeItems.reduce((sum, item) => sum + (parseFloat(item.amount) || 0), 0);

        if (!dnttData.project) return setFormError("Vui lòng chọn Công trình!");
        if (!dnttData.recipient || !dnttData.recipient.trim()) return setFormError("Vui lòng nhập Tên đối tượng thụ hưởng!");

        const cleanedDnttData = {
            ...dnttData,
            items: activeItems,
            explanationFiles: dnttData.explanationFiles || []
        };

        if (cleanedDnttData.docType === 'TTL' || cleanedDnttData.docType === 'DNTUCH') {
            const hasEmptySTK = cleanedDnttData.items.some(item => !item.bankAccountNumber || item.bankAccountNumber.trim() === '');
            if (hasEmptySTK) return setFormError("Vui lòng nhập Số tài khoản (SỐ TK) cho tất cả các đối tượng!");
        } else {
            if (cleanedDnttData.paymentMethod === 'chuyen_khoan' && (!cleanedDnttData.bankAccountNumber || cleanedDnttData.bankAccountNumber.trim() === '')) {
                return setFormError("Vui lòng nhập Số tài khoản trong phần Hình thức nhận tiền!");
            }
        }

        // QS/ADMIN sửa trực tiếp: giữ nguyên trạng thái, người lập và các trường đã có (chữ ký QS...)
        const editingItem = editingId ? dnttList.find(d => d.id === editingId) : null;
        const isDirectEdit = !!editingItem && canEditAnyDntt && editingItem.status !== STATUSES.REJECTED;
        let existingParsed = {};
        if (isDirectEdit) {
            try { existingParsed = typeof editingItem.reason === 'string' ? JSON.parse(editingItem.reason || '{}') : (editingItem.reason || {}); } catch (err) { existingParsed = {}; }
        }

        const payload = {
            doc_type: cleanedDnttData.docType,
            project_name: cleanedDnttData.project,
            recipient: cleanedDnttData.recipient,
            total_amount: finalTotalAmount,
            reason: JSON.stringify(isDirectEdit ? { ...existingParsed, ...cleanedDnttData } : cleanedDnttData)
        };

        if (editingId && onUpdateDNTT) {
            await onUpdateDNTT(editingId, payload, { keepStatus: isDirectEdit });
        } else {
            await onAddDNTT(payload);
        }

        setView('list');
        resetDnttForm();
    };

    const handleEditItem = (item) => {
        try {
            const parsed = typeof item.reason === 'string' ? JSON.parse(item.reason) : item.reason;
            setDnttData({
                docType: parsed.docType || (item.doc_type === 'Đơn Vật Tư' ? 'DNTT' : 'DNTT'),
                project: parsed.project || item.project_name || '',
                recipient: parsed.recipient || item.recipient || '',
                department: parsed.department || '',
                date: parsed.date || new Date().toISOString().split('T')[0],
                items: parsed.items && parsed.items.length > 0 ? parsed.items : [{ id: Date.now(), content: '', amount: 0, note: '', maChi: '', bankAccountName: '', bankAccountNumber: '', bankName: '' }],
                paymentMethod: parsed.paymentMethod || 'tien_mat',
                bankAccountName: parsed.bankAccountName || '',
                bankAccountNumber: parsed.bankAccountNumber || '',
                bankName: parsed.bankName || '',
                bankBranch: parsed.bankBranch || '',
                explanationFiles: Array.isArray(parsed?.explanationFiles) ? parsed.explanationFiles : []
            });
            setEditingId(item.id);
            setView('create');
        } catch (e) {
            console.error("Error parsing item for edit", e);
        }
    };

    const getPrintDateComponents = (dateStr) => {
        if (!dateStr) return { day: '...', month: '...', year: '...' };
        const d = new Date(dateStr);
        if (isNaN(d.getTime())) return { day: '...', month: '...', year: '...' };
        return {
            day: d.getDate().toString().padStart(2, '0'),
            month: (d.getMonth() + 1).toString().padStart(2, '0'),
            year: d.getFullYear().toString()
        };
    };

    const handleApproveQS = async (targetItem, closeModal = false) => {
        const qsSignature = currentUser?.signature_url || '';
        const qsName = currentUser?.full_name || currentUser?.name || currentUser?.username || '';
        
        let currentReason = targetItem.reason;
        let parsed = null;
        try {
            parsed = typeof currentReason === 'string' ? JSON.parse(currentReason || '{}') : (currentReason || {});
        } catch(e) { parsed = {}; }

        if (targetItem.parsed?.items && targetItem.parsed.items.length > 0) {
            parsed = { ...targetItem.parsed, ...parsed };
        }

        if (!Array.isArray(parsed.items) || parsed.items.length === 0) {
            try {
                const { data } = await supabase.from('approval_requests').select('reason').eq('id', targetItem.id).single();
                if (data?.reason) {
                    const dbParsed = typeof data.reason === 'string' ? JSON.parse(data.reason) : data.reason;
                    if (dbParsed && typeof dbParsed === 'object' && Array.isArray(dbParsed.items) && dbParsed.items.length > 0) {
                        parsed = { ...dbParsed, ...parsed };
                    }
                }
            } catch(e) {}
        }

        if (!Array.isArray(parsed.items) || parsed.items.length === 0) {
            parsed.items = [{
                id: 1,
                maChi: '',
                content: targetItem.title || targetItem.notes || (targetItem.recipient ? `Thanh toán cho ${targetItem.recipient}` : 'Chi phí'),
                amount: targetItem.total_amount || 0,
                note: ''
            }];
        }
        if (!parsed.recipient) parsed.recipient = targetItem.recipient || '';
        if (!parsed.project) parsed.project = targetItem.project_name || '';
        if (!parsed.docType) parsed.docType = targetItem.doc_type || 'DNTT';

        parsed.qs_signature = qsSignature;
        parsed.qs_name = qsName;

        const newReasonStr = JSON.stringify(parsed);
        if (onUpdateLocalDNTT) {
            onUpdateLocalDNTT(targetItem.id, { reason: newReasonStr, status: STATUSES.WAITING_PRINT });
        }
        await onUpdateStatus(targetItem.id, STATUSES.WAITING_PRINT, { reason: newReasonStr });
        if (closeModal) setPrintItem(null);
    };

    const handleRevertToWaitingQS = async (item) => {
        let currentReason = item.reason;
        let parsed = null;
        try {
            parsed = typeof currentReason === 'string' ? JSON.parse(currentReason || '{}') : (currentReason || {});
        } catch(e) { parsed = {}; }

        if (!Array.isArray(parsed.items) || parsed.items.length === 0) {
            try {
                const { data } = await supabase.from('approval_requests').select('reason').eq('id', item.id).single();
                if (data?.reason) {
                    const dbParsed = typeof data.reason === 'string' ? JSON.parse(data.reason) : data.reason;
                    if (dbParsed && typeof dbParsed === 'object') {
                        parsed = { ...dbParsed, ...parsed };
                    }
                }
            } catch(e) {}
        }

        if (!Array.isArray(parsed.items) || parsed.items.length === 0) {
            parsed.items = [{
                id: 1,
                maChi: '',
                content: item.title || item.notes || (item.recipient ? `Thanh toán cho ${item.recipient}` : 'Chi phí'),
                amount: item.total_amount || 0,
                note: ''
            }];
        }
        if (!parsed.recipient) parsed.recipient = item.recipient || '';
        if (!parsed.project) parsed.project = item.project_name || '';
        if (!parsed.docType) parsed.docType = item.doc_type || 'DNTT';

        delete parsed.qs_signature;
        delete parsed.qs_name;

        const newReasonStr = JSON.stringify(parsed);
        if (onUpdateLocalDNTT) {
            onUpdateLocalDNTT(item.id, { reason: newReasonStr, status: STATUSES.WAITING_QS });
        }
        await onUpdateStatus(item.id, STATUSES.WAITING_QS, { reason: newReasonStr });
    };

    const openPrintPreview = async (item) => {
        if (!item) return;
        let currentReason = item.reason;
        if (!currentReason && item.id) {
            try {
                const { data } = await supabase.from('approval_requests').select('reason').eq('id', item.id).single();
                if (data?.reason) {
                    currentReason = data.reason;
                    if (onUpdateLocalDNTT) onUpdateLocalDNTT(item.id, { reason: data.reason });
                }
            } catch(e) {}
        }

        let parsed = null;
        try {
            if (typeof currentReason === 'string' && currentReason.trim()) {
                parsed = JSON.parse(currentReason);
            } else if (currentReason && typeof currentReason === 'object') {
                parsed = currentReason;
            }
        } catch(e) {
            parsed = null;
        }

        const dateStr = item.created_at ? String(item.created_at).split('T')[0] : new Date().toISOString().split('T')[0];

        if (!parsed || typeof parsed !== 'object') {
            parsed = {
                docType: item.doc_type === 'DNTU' ? 'DNTU' : (item.doc_type || 'DNTT'),
                date: dateStr,
                recipient: item.recipient || '',
                project: item.project_name || '',
                items: [{ id: 1, maChi: '', content: (typeof currentReason === 'string' ? currentReason : '') || item.title || item.notes || 'Chi phí', amount: item.total_amount || 0, note: '' }],
                paymentMethod: 'tien_mat',
                bankAccountName: item.recipient || '',
                bankAccountNumber: '',
                bankName: '',
                bankBranch: ''
            };
        }
        if (!parsed.docType) parsed.docType = item.doc_type || 'DNTT';
        if (!Array.isArray(parsed.items) || parsed.items.length === 0) {
            parsed.items = [{
                id: 1,
                maChi: '',
                content: (typeof currentReason === 'string' && currentReason && !currentReason.startsWith('{') ? currentReason : '') || item.title || item.notes || (item.recipient ? `Thanh toán cho ${item.recipient}` : 'Chi phí'),
                amount: item.total_amount || 0,
                note: ''
            }];
        }
        if (!parsed.recipient) parsed.recipient = item.recipient || '';
        if (!parsed.project) parsed.project = item.project_name || '';
        if (!parsed.paymentMethod) parsed.paymentMethod = 'chuyen_khoan';
        if (!parsed.bankAccountName) parsed.bankAccountName = item.recipient || '';
        if (!parsed.date) parsed.date = dateStr;

        setPrintItem({ ...item, reason: currentReason, parsed });
    };

    // ===== Người in phiếu =====
    const [printInfo, setPrintInfo] = useState(null); // { loading, name, at } của phiếu đang xem

    const getUserDisplayName = (username) => {
        const user = (usersList || []).find(u => u.username === username);
        return user?.name || user?.full_name || username || '';
    };

    const parseReasonObject = (reason) => {
        try {
            const obj = typeof reason === 'string' ? JSON.parse(reason) : reason;
            return obj && typeof obj === 'object' ? obj : null;
        } catch (e) {
            return null;
        }
    };

    // Ghi người in vào phiếu (lưu trong reason). Đọc lại reason mới nhất từ DB để không ghi đè dữ liệu khác.
    const recordPrint = async (item) => {
        const entry = {
            username: currentUser?.username || '',
            name: currentUser?.name || currentUser?.full_name || currentUser?.username || '',
            at: new Date().toISOString()
        };
        setPrintInfo({ name: entry.name, at: entry.at });
        try {
            const { data, error } = await supabase.from('approval_requests').select('reason').eq('id', item.id).single();
            if (error) throw error;
            const parsed = parseReasonObject(data?.reason);
            if (!parsed) return; // phiếu cũ lưu lý do dạng chữ: không đụng vào
            parsed.print_log = [...(Array.isArray(parsed.print_log) ? parsed.print_log : []), entry];
            const reason = JSON.stringify(parsed);
            onUpdateLocalDNTT?.(item.id, { reason });
            setPrintItem(prev => prev && prev.id === item.id ? { ...prev, reason, parsed: { ...prev.parsed, print_log: parsed.print_log } } : prev);
            const { error: saveError } = await supabase.from('approval_requests').update({ reason }).eq('id', item.id);
            if (saveError) throw saveError;
        } catch (e) {
            console.warn('Không lưu được người in:', e);
        }
    };

    useEffect(() => {
        if (!printItem?.id) { setPrintInfo(null); return; }
        const printLog = printItem.parsed?.print_log;
        if (Array.isArray(printLog) && printLog.length > 0) {
            setPrintInfo(printLog[printLog.length - 1]);
            return;
        }
        if (![STATUSES.APPROVED, STATUSES.PAID, STATUSES.ACCOUNTED].includes(printItem.status) || printItem.doc_type === 'Đơn Vật Tư') {
            setPrintInfo(null);
            return;
        }
        // Phiếu in trước khi có print_log: lấy từ nhật ký hoạt động (lần chuyển sang "Approved" khi bấm "Chưa in")
        let cancelled = false;
        setPrintInfo({ loading: true });
        (async () => {
            const { data } = await supabase
                .from('activity_logs')
                .select('username, created_at')
                .eq('module', 'Đề nghị thanh toán')
                .like('description', `%(ID: ${printItem.id}) thành: ${STATUSES.APPROVED}`)
                .order('created_at', { ascending: false })
                .limit(1);
            if (cancelled) return;
            const log = data?.[0];
            setPrintInfo(log ? { name: getUserDisplayName(log.username), at: log.created_at } : { name: '' });
        })();
        return () => { cancelled = true; };
    }, [printItem?.id, printItem?.status, printItem?.parsed?.print_log?.length]);

    // Mở phiếu được yêu cầu từ nơi khác (vd: cột PDF ở Lịch sử chi tiền)
    useEffect(() => {
        if (!openPrintId) return;
        let cancelled = false;
        (async () => {
            let item = (dnttList || []).find(d => d.id === openPrintId);
            if (!item) {
                const { data } = await supabase.from('approval_requests').select('*').eq('id', openPrintId).maybeSingle();
                item = data;
            }
            if (cancelled) return;
            if (item) await openPrintPreview(item);
            else alert('Không tìm thấy phiếu DNTT này (có thể đã bị xóa).');
            onPrintOpened?.();
        })();
        return () => { cancelled = true; };
    }, [openPrintId]);

    const wasPrintOpenRef = useRef(false);
    useEffect(() => {
        if (printItem) { wasPrintOpenRef.current = true; return; }
        if (printOnly && wasPrintOpenRef.current) {
            wasPrintOpenRef.current = false;
            onPrintClosed?.();
        }
    }, [printItem]);

    const openDistributeModal = async (item) => {
        let currentReason = item.reason;
        if (!currentReason && item.id) {
            try {
                const { data } = await supabase.from('approval_requests').select('reason').eq('id', item.id).single();
                if (data?.reason) {
                    currentReason = data.reason;
                    if (onUpdateLocalDNTT) onUpdateLocalDNTT(item.id, { reason: data.reason });
                }
            } catch(e) {}
        }

        let parsed = null;
        try {
            if (typeof currentReason === 'string' && currentReason.trim()) {
                parsed = JSON.parse(currentReason);
            } else if (currentReason && typeof currentReason === 'object') {
                parsed = currentReason;
            }
        } catch(e) {
            parsed = null;
        }

        if (!parsed || typeof parsed !== 'object') {
            parsed = {
                docType: item.doc_type || 'DNTT',
                items: [{
                    content: (typeof currentReason === 'string' ? currentReason : '') || item.title || item.notes || `Thanh toán ${item.doc_type || 'DNTT'}`,
                    amount: item.total_amount || 0,
                    note: ''
                }],
                paymentMethod: 'tien_mat'
            };
        }
        if (!Array.isArray(parsed.items) || parsed.items.length === 0) {
            parsed.items = [{
                content: (typeof currentReason === 'string' ? currentReason : '') || item.title || item.notes || `Thanh toán ${item.doc_type || 'DNTT'}`,
                amount: item.total_amount || 0,
                note: ''
            }];
        }

        let items = Array.isArray(parsed.items) ? parsed.items : [];
        let paymentMethod = parsed.paymentMethod || 'tien_mat';
        let orderPhase = parsed.orderPhase || (items[0]?.note ? items[0].note.split(' | ')[1] : null) || parsed.phase || null;
        
        let combinedContent = `Thanh toán ${item.doc_type || 'DNTT'}`;
        if (item.doc_type === 'Đơn Vật Tư') {
            combinedContent = orderPhase ? `Thanh toán ${orderPhase}` : 'Thanh toán Đơn Vật Tư';
        } else if (items.length > 0) {
            combinedContent = items.map(it => it?.content).filter(Boolean).join('; ');
            if (combinedContent.length > 150) {
                combinedContent = combinedContent.substring(0, 147) + '...';
            }
        } else {
            combinedContent = (typeof currentReason === 'string' && currentReason) ? `[${item.doc_type || 'DNTT'}] ${currentReason}` : `Thanh toán ${item.doc_type || 'DNTT'}`;
        }

        if (!combinedContent) combinedContent = `Thanh toán ${item.doc_type || 'DNTT'}`;

        const finalItems = items.length > 0 ? items.map(it => ({
            content: it?.content || combinedContent,
            amount: parseFloat(it?.amount) || parseFloat(item.total_amount) || 0,
            note: it?.note || orderPhase || ''
        })) : [{
            content: combinedContent,
            amount: parseFloat(item.total_amount) || 0,
            note: orderPhase || ''
        }];
        
        const today = new Date().toISOString().split('T')[0];
        setHachToanDate(today);
        setDistributeItem({ ...item, reason: currentReason, paymentMethod, orderPhase });
        setDistributionData(finalItems.map(it => ({
            content: it.content || '',
            amount: parseFloat(it.amount) || 0,
            code: '621', // Mặc định vật tư
            note: it.note || '',
            accountingDate: today,
            invoiceDate: today,
            invoiceNumber: '',
            correspondingAccount: item.doc_type === 'Đơn Vật Tư' ? '331' : (paymentMethod === 'tien_mat' ? '1111' : '1121'),
            invoiceFiles: []
        })));
        setDistributeOption('auto');
    };

    const handleDistributeOptionChange = (option) => {
        setDistributeOption(option);
        if (option === 'auto' && distributeItem) {
            try {
                let parsed = null;
                if (typeof distributeItem.reason === 'string' && distributeItem.reason.trim()) {
                    parsed = JSON.parse(distributeItem.reason);
                } else if (distributeItem.reason && typeof distributeItem.reason === 'object') {
                    parsed = distributeItem.reason;
                }
                let originalItems = (parsed && Array.isArray(parsed.items)) ? parsed.items : [];
                if (distributeItem.doc_type === 'Đơn Vật Tư') {
                    originalItems = [{ amount: distributeItem.total_amount || 0 }];
                }
                setDistributionData(prev => prev.map((d, i) => ({
                    ...d,
                    amount: originalItems[i] ? (parseFloat(originalItems[i].amount) || 0) : (parseFloat(distributeItem.total_amount) || 0)
                })));
            } catch(e) {
                setDistributionData(prev => [{...prev[0], amount: parseFloat(distributeItem.total_amount) || 0}]);
            }
        }
    };

    const handleSaveDistribution = () => {
        const totalSum = distributionData.reduce((sum, d) => sum + (parseFloat(d.amount) || 0), 0);
        if (Math.abs(totalSum - distributeItem.total_amount) > 10) {
            setConfirmModal({
                isOpen: true,
                message: "Tổng tiền phân bổ không khớp với tổng tiền phiếu. Bạn vẫn muốn tiếp tục?",
                onConfirm: () => {
                    setConfirmModal({ isOpen: false, message: '', onConfirm: null });
                    handleDebtConfirm(hachToanThanhToanStatus);
                }
            });
            return;
        }

        handleDebtConfirm(hachToanThanhToanStatus);
    };

    const handleDebtConfirm = (status) => {
        const payload = distributionData.map(d => ({
            project_name: distributeItem.project_name,
            code: d.code,
            debit: parseFloat(d.amount) || 0,
            note: `[${distributeItem.orderPhase ? distributeItem.orderPhase : `Đợt ${distributeItem.phase || 1}`}] [${distributeItem.doc_type}] ${d.content}`,
            recipient: (d.recipient !== undefined && d.recipient !== null && d.recipient !== '') ? d.recipient : distributeItem.recipient,
            corresponding_account: d.correspondingAccount || (distributeItem.paymentMethod === 'tien_mat' ? '1111' : '1121'),
            accounting_date: d.accountingDate || hachToanDate || new Date().toISOString().split('T')[0],
            invoice_date: d.invoiceDate || null,
            invoice_no: d.invoiceNumber,
            material_invoice_files: d.invoiceFiles || []
        }));

        onAccountDNTT(distributeItem.id, payload);

        if (onAddDebt) {
            const hasVatTu = distributionData.some(d => ['621', '623'].includes(d.code));
            const categoryPrefix = hasVatTu ? '[VẬT TƯ] ' : '[TỔ ĐỘI] ';
            
            const phaseInfo = distributeItem.orderPhase ? ` - ${distributeItem.orderPhase}` : (distributeItem.phase ? ` - Đợt ${distributeItem.phase}` : '');
            
            let debtAmount = distributeItem.total_amount || 0;
            if (distributeItem.doc_type === 'Đơn Vật Tư' || hasVatTu) {
                debtAmount = Math.round(debtAmount * 1.08);
            }

            const chosenRecipient = distributionData.find(d => d.recipient)?.recipient || distributeItem.recipient;

            onAddDebt({
                project_name: distributeItem.project_name,
                partner_name: chosenRecipient || 'Đối tác/Nhà cung cấp',
                debt_type: 'CẦN TRẢ',
                amount: debtAmount,
                status: status || 'CHƯA XONG',
                note: `${categoryPrefix}Thanh toán chi phí${phaseInfo} - [${distributeItem.doc_type}] ${distributeItem.id.slice(0, 8)}`
            });
        }

        setDistributeItem(null);
        setFilter('accounted'); // Chuyển sang tab hoàn tất sau khi xong
    };

    const getStatusStyle = (status) => {
        switch(status) {
            case STATUSES.WAITING_PRINT: return 'bg-purple-100 text-purple-700 border-purple-200';
            case STATUSES.APPROVED: return 'bg-green-100 text-green-700 border-green-200';
            case STATUSES.REJECTED: return 'bg-red-100 text-red-700 border-red-200';
            case STATUSES.PAID: return 'bg-blue-100 text-blue-700 border-blue-200';
            case STATUSES.ACCOUNTED: return 'bg-slate-100 text-slate-700 border-slate-200';
            default: return 'bg-amber-100 text-amber-700 border-amber-200';
        }
    };

    // Role permissions
    const userRole = currentUser?.role?.toUpperCase();
    const isAdminOrManager = ['ADMIN', 'GIÁM ĐỐC', 'PHÓ GIÁM ĐỐC', 'PHÓ GĐ'].includes(userRole);
    const canApproveQS = isAdminOrManager || ['QS', 'QS TRƯỞNG'].includes(userRole);
    const canApproveKT = isAdminOrManager || ['KẾ TOÁN', 'KẾ TOÁN THUẾ', 'KẾ TOÁN TỔNG HỢP', 'KẾ TOÁN VẬT TƯ', 'KẾ TOÁN CHI PHÍ', 'QS', 'QS TRƯỞNG'].includes(userRole);
    const isKeToan = ['KẾ TOÁN', 'KẾ TOÁN THUẾ', 'KẾ TOÁN TỔNG HỢP', 'KẾ TOÁN VẬT TƯ', 'KẾ TOÁN CHI PHÍ'].includes(userRole);
    // QS & ADMIN được sửa trực tiếp mọi thông tin phiếu (chưa chi tiền) mà không cần từ chối rồi gửi lại
    const canEditAnyDntt = ['ADMIN', 'QS', 'QS TRƯỞNG'].includes(userRole);
    const canPay = canApproveKT || userRole === 'THƯ KÝ';
    const editingItemForm = editingId ? dnttList.find(d => d.id === editingId) : null;
    const isDirectEditForm = !!editingItemForm && canEditAnyDntt && editingItemForm.status !== STATUSES.REJECTED;
    // Khi sửa phiếu của người khác: chữ ký/tên NGƯỜI ĐỀ NGHỊ vẫn là người lập phiếu
    const formCreatorUsername = editingItemForm?.created_by || currentUser?.username;
    const formCreator = (currentUser?.username === formCreatorUsername ? currentUser : usersList?.find(u => u.username === formCreatorUsername)) || currentUser;
    const canAccount = canApproveKT;
    const showApproveButtons = !printOnly && (activeTab === 'approvals' || userRole === 'ADMIN' || canApproveKT);

    const getDisplayTitle = (item) => {
        if (!item) return '';
        if (item.doc_type === 'TTL' || item.doc_type === 'DNTUCH') {
            return 'TẠM ỨNG CƠ HỮU';
        }
        let displayTitle = 'Đề nghị thanh toán';
        try {
            const parsed = typeof item.reason === 'string' ? JSON.parse(item.reason || '{}') : (item.reason || {});
            if (item.doc_type === 'Đơn Vật Tư') {
                const phase = parsed?.orderPhase || (typeof parsed?.items?.[0]?.note === 'string' ? parsed.items[0].note.split(' | ')[1] : '') || '';
                const content = typeof parsed?.items?.[0]?.content === 'string' ? parsed.items[0].content : (typeof parsed?.items?.[0]?.name === 'string' ? parsed.items[0].name : '');
                displayTitle = phase || content || 'Đơn Vật Tư';
            } else if (Array.isArray(parsed?.items) && parsed.items.length > 0) {
                const first = parsed.items[0];
                displayTitle = typeof first?.content === 'string' ? first.content : (typeof first?.name === 'string' ? first.name : (first?.content ? String(first.content) : 'Đề nghị thanh toán'));
            }
        } catch(e) {}
        
        if (displayTitle === 'Đề nghị thanh toán') {
            if (item.title && typeof item.title === 'string' && item.title.trim() && item.title !== 'Đề nghị thanh toán') {
                displayTitle = item.title;
            } else if (item.notes && typeof item.notes === 'string' && item.notes.trim()) {
                displayTitle = item.notes;
            } else if (item.recipient && typeof item.recipient === 'string') {
                displayTitle = `Thanh toán cho ${item.recipient}`;
            }
        }
        return typeof displayTitle === 'string' ? displayTitle : String(displayTitle || '');
    };

    const filteredList = dnttList.filter(d => {
        // filter by tab status
        if (filter === 'active') {
            if ([STATUSES.APPROVED, STATUSES.PAID, STATUSES.ACCOUNTED, STATUSES.REJECTED].includes(d.status)) return false;
        } else if (filter === 'approved') {
            if (d.status !== STATUSES.APPROVED) return false;
        } else if (filter === 'paid') {
            if (d.status !== STATUSES.PAID) return false;
        } else if (filter === 'accounted') {
            if (d.status !== STATUSES.ACCOUNTED) return false;
        } else if (filter === 'rejected') {
            if (d.status !== STATUSES.REJECTED) return false;
        }

        // filter by search term
        if (searchTerm) {
            const term = searchTerm.toLowerCase();
            const displayTitle = String(getDisplayTitle(d) || '').toLowerCase();
            return (
                String(d.project_name || '').toLowerCase().includes(term) ||
                String(d.recipient || '').toLowerCase().includes(term) ||
                String(d.total_amount || '').toLowerCase().includes(term) ||
                displayTitle.includes(term) ||
                String(d.doc_type || '').toLowerCase().includes(term) ||
                String(d.id || '').toLowerCase().includes(term)
            );
        }

        return true;
    });

    const printModal = printItem ? (
                <div className="fixed inset-0 bg-slate-900/70 print:bg-transparent backdrop-blur-md z-[1000] flex items-start justify-center p-4 overflow-y-auto print:static print:block print:p-0 print:m-0">
                    <div className={`bg-white rounded-3xl shadow-2xl w-full max-w-6xl overflow-hidden my-8 animate-in zoom-in-95 duration-300 print:shadow-none print:m-0 print:max-w-none print:w-full print:rounded-none`}>
                        <ErrorBoundary onReset={() => setPrintItem(null)} resetText="Đóng phiếu">
                            {/* Control Bar (No Print) */}
                            <header className="bg-slate-900 text-white p-4 sm:p-6 flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 no-print print:hidden">
                                <div className="flex items-center gap-3">
                                    <Printer className="text-blue-500" />
                                    <h3 className="text-lg sm:text-xl font-bold">Xem Trước & In Phiếu</h3>
                                </div>
                                <div className="flex items-center gap-3 w-full sm:w-auto justify-end">

                                    {showApproveButtons && printItem.status === STATUSES.WAITING_QS && canApproveQS && (
                                        <>
                                            <button onClick={() => handleApproveQS(printItem, true)} className="bg-blue-600 text-white px-4 py-2 sm:py-2.5 rounded-xl font-bold hover:bg-blue-700 transition flex items-center gap-2 text-sm shadow-lg"><Check size={16}/> Duyệt</button>
                                            <button onClick={() => {
                                                onUpdateStatus(printItem.id, STATUSES.REJECTED);
                                                setPrintItem(null);
                                            }} className="bg-red-50 text-red-600 px-4 py-2 sm:py-2.5 rounded-xl font-bold hover:bg-red-600 hover:text-white transition flex items-center gap-2 text-sm border border-red-100"><X size={16}/> Từ chối</button>
                                        </>
                                    )}
                                    {showApproveButtons && printItem.status === STATUSES.WAITING_ACC && canApproveKT && (
                                        <>
                                            <button onClick={() => {
                                                onUpdateStatus(printItem.id, STATUSES.WAITING_PRINT);
                                                setPrintItem(null);
                                            }} className="bg-blue-600 text-white px-4 py-2 sm:py-2.5 rounded-xl font-bold hover:bg-blue-700 transition flex items-center gap-2 text-sm shadow-lg"><Check size={16}/> Duyệt</button>
                                            <button onClick={() => {
                                                onUpdateStatus(printItem.id, STATUSES.REJECTED);
                                                setPrintItem(null);
                                            }} className="bg-red-50 text-red-600 px-4 py-2 sm:py-2.5 rounded-xl font-bold hover:bg-red-600 hover:text-white transition flex items-center gap-2 text-sm border border-red-100"><X size={16}/> Từ chối</button>
                                        </>
                                    )}
                                    {showApproveButtons && printItem.status === STATUSES.APPROVED && canPay && (
                                        <button 
                                            onClick={() => { 
                                                let c = '';
                                                try {
                                                    const p = typeof printItem.reason === 'string' ? JSON.parse(printItem.reason || '{}') : (printItem.reason || {});
                                                    p.project = printItem.project_name || p.project;
                                                    c = typeof getTransferContent === 'function' ? getTransferContent(p) : (printItem.project_name || '');
                                                } catch(e) { c = printItem.project_name || ''; }
                                                
                                                const unaccented = String(c || '').normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/đ/g, "d").replace(/Đ/g, "D");
                                                setQrTransferContent(unaccented);
                                                setPrintItem(null);
                                                setTimeout(() => {
                                                    setQrPaymentModal(printItem); 
                                                    setActiveQrIndex(null); 
                                                }, 100);
                                            }} 
                                            className="bg-indigo-600 hover:bg-indigo-700 text-white px-4 sm:px-5 py-2 sm:py-2.5 rounded-xl font-bold transition flex items-center gap-2 text-sm shadow-lg shadow-indigo-600/20"
                                        >
                                            <Coins size={16}/> Tiến hành thanh toán
                                        </button>
                                    )}
                                    <button 
                                        onClick={() => {
                                            window.print();
                                            recordPrint(printItem);
                                        }}
                                        className="bg-blue-600 hover:bg-blue-700 text-white px-4 sm:px-6 py-2 sm:py-2.5 rounded-xl font-bold transition flex items-center gap-2 text-sm shadow-lg shadow-blue-600/25"
                                        title="In toàn bộ phiếu và các trang giải trình đính kèm"
                                    >
                                        <Printer size={16} /> 
                                        {Array.isArray(printItem.parsed?.explanationFiles) && printItem.parsed.explanationFiles.length > 0 
                                            ? 'In Phiếu & Giải Trình (A4)' 
                                            : 'In Phiếu (A4)'}
                                    </button>
                                    <button 
                                        onClick={() => setPrintItem(null)} 
                                        className="p-2 bg-slate-800 rounded-xl text-slate-400 hover:text-white transition"
                                    >
                                        <X size={18} />
                                    </button>
                                </div>
                            </header>
                            {printInfo && (
                                <div className="bg-purple-50 border-b border-purple-200 text-purple-800 px-4 sm:px-6 py-2.5 text-sm font-medium flex items-center gap-2 no-print print:hidden">
                                    <User size={16} />
                                    {printInfo.loading
                                        ? 'Đang tra người in...'
                                        : printInfo.name
                                            ? <span>Người in: <strong>{printInfo.name}</strong> — {formatDateTimeVN(printInfo.at)}</span>
                                            : 'Phiếu đã in nhưng không có dữ liệu người in.'}
                                </div>
                            )}

                            <div className="p-4 sm:p-8 bg-slate-100 max-h-[75vh] overflow-y-auto custom-scrollbar flex flex-col items-center gap-6 print:block print:p-0 print:bg-white print:max-h-none print:overflow-visible">
                                <style>{`
                                    /* Bỏ qua cache globals.css bằng bộ chọn có độ ưu tiên cao */
                                    .print-area.document-view, .print-area.document-view * {
                                        font-family: 'Times New Roman', Times, serif;
                                    }
                                    @media print { 
                                        @page { size: ${printItem.parsed?.docType === 'TTL' || printItem.parsed?.docType === 'DNTUCH' ? 'landscape' : 'portrait'}; margin: 10mm; } 
                                        .print-area div.signature-wrapper {
                                            height: 96px !important;
                                            min-height: 96px !important;
                                            display: flex !important;
                                        }
                                        .print-area div.signature-text {
                                            font-family: 'Allura', cursive !important;
                                            color: #1d4ed8 !important;
                                            -webkit-print-color-adjust: exact !important;
                                            print-color-adjust: exact !important;
                                        }
                                        .print-page-break {
                                            page-break-before: always !important;
                                            break-before: page !important;
                                            display: block !important;
                                            width: 100% !important;
                                            margin: 0 !important;
                                            padding: 0 !important;
                                        }
                                        .print-page-break img {
                                            max-width: 100% !important;
                                            height: auto !important;
                                        }
                                    }
                                `}</style>
                                <div className={`print-area document-view bg-white p-4 sm:p-10 shadow-md border border-slate-200 w-full ${printItem.parsed?.docType === 'TTL' || printItem.parsed?.docType === 'DNTUCH' ? 'max-w-[1250px]' : 'max-w-[1100px]'} text-[18px] text-black mx-auto print:max-w-none print:w-full print:border-none print:shadow-none print:p-0 print:m-0`}>
                                    {(() => {
                                        const parsedData = (printItem.parsed && typeof printItem.parsed === 'object') ? printItem.parsed : {};
                                        const isMaterialOrder = printItem.doc_type === 'Đơn Vật Tư' || parsedData.docType === 'Đơn Vật Tư';

                                        if (isMaterialOrder) {
                                            const parseItemDetails = (item) => {
                                                if (!item || typeof item !== 'object') {
                                                    return { name: String(item || ''), colorCode: '', unit: '', qty: 0, price: 0, total: 0, note: '' };
                                                }
                                                let name = typeof item.name === 'string' ? item.name : (typeof item.content === 'string' ? item.content : '');
                                                let colorCode = item.colorCode || item.color_code || '';
                                                let unit = item.unit || item.dvt || '';
                                                let qty = item.quantity || item.qty || item.sl || 0;
                                                let price = item.price || 0;
                                                let total = item.total || item.amount || 0;
                                                let note = typeof item.note === 'string' ? item.note : '';

                                                if (typeof item.content === 'string') {
                                                    const nameMatch = item.content.match(/- Tên vật tư:\s*([^\n]+)/);
                                                    if (nameMatch) name = nameMatch[1].trim();

                                                    const colorMatch = item.content.match(/- Mã màu:\s*([^\n]+)/);
                                                    if (colorMatch) colorCode = colorMatch[1].trim();

                                                    const unitMatch = item.content.match(/- Đơn vị:\s*([^\n]+)/);
                                                    if (unitMatch) unit = unitMatch[1].trim();

                                                    const slMatch = item.content.match(/- SL:\s*([^\n]+)/);
                                                    if (slMatch) qty = slMatch[1].trim();

                                                    const priceMatch = item.content.match(/- Đơn giá:\s*([^\n]+)/);
                                                    if (priceMatch) price = priceMatch[1].trim();
                                                }

                                                const qtyNum = parseFloat(qty) || 0;
                                                const priceNum = typeof price === 'number' ? price : (parseFloat(String(price).replace(/[^0-9.]/g, '')) || 0);
                                                const totalNum = total ? (parseFloat(total) || 0) : (qtyNum * priceNum);

                                                return { 
                                                    name: String(name || ''), 
                                                    colorCode: String(colorCode || ''), 
                                                    unit: String(unit || ''), 
                                                    qty: qtyNum, 
                                                    price: priceNum, 
                                                    total: totalNum, 
                                                    note: String(note || '') 
                                                };
                                            };

                                            const filterValidItems = (itemsList) => {
                                                if (!Array.isArray(itemsList)) return [];
                                                return itemsList.map(it => parseItemDetails(it)).filter(it => it.qty > 0 || it.total > 0 || it.name);
                                            };

                                            let categories = [];
                                            let flatItems = [];

                                            if (Array.isArray(parsedData.items) && parsedData.items.length > 0 && Array.isArray(parsedData.items[0]?.items)) {
                                                categories = parsedData.items.map(cat => ({
                                                    name: String(cat?.categoryName || cat?.name || 'HỆ VẬT TƯ'),
                                                    items: filterValidItems(cat?.items)
                                                })).filter(cat => cat.items.length > 0);
                                            } else if (Array.isArray(parsedData.items)) {
                                                flatItems = filterValidItems(parsedData.items);
                                            }

                                            let subtotal = 0;
                                            if (categories.length > 0) {
                                                subtotal = categories.reduce((sum, cat) => sum + cat.items.reduce((s, it) => s + it.total, 0), 0);
                                            } else if (flatItems.length > 0) {
                                                subtotal = flatItems.reduce((sum, it) => sum + it.total, 0);
                                            }

                                            const vat = Math.round(subtotal * 0.08);
                                            const totalAfterTax = subtotal > 0 ? (subtotal + vat) : (parseFloat(printItem.total_amount || parsedData.totalAmount) || 0);
                                            const reasonStr = typeof printItem.reason === 'string' ? printItem.reason : '';
                                            const orderPhaseStr = String(parsedData.orderPhase || printItem.orderPhase || (reasonStr ? reasonStr.match(/(?:ĐỢT|Đợt)\s*\d+/i)?.[0] : '') || '');
                                            const displayRecipient = typeof printItem.recipient === 'string' ? printItem.recipient : (parsedData.recipient || parsedData.supplier || '');

                                            return (
                                                <div className="font-serif text-black leading-relaxed">
                                                    {/* Header Title */}
                                                    <div className="text-center mb-6 border-b-2 border-black pb-4">
                                                        <h2 className="text-2xl sm:text-3xl font-black uppercase tracking-wide">
                                                            ĐƠN ĐẶT HÀNG VẬT TƯ SƠN NƯỚC {orderPhaseStr.toUpperCase()}
                                                        </h2>
                                                        <h3 className="text-lg font-bold uppercase mt-1">
                                                            {displayRecipient}
                                                        </h3>
                                                    </div>

                                                    {/* Metadata */}
                                                    <div className="grid grid-cols-2 gap-x-8 gap-y-2 text-sm sm:text-base mb-6 border-b border-black pb-4">
                                                        <p><strong>DỰ ÁN:</strong> <span className="font-bold uppercase">{String(printItem.project_name || parsedData.project || '-')}</span></p>
                                                        <p><strong>NGÀY ĐẶT:</strong> {formatDateVN(parsedData.date || printItem.created_at)}</p>
                                                        <p><strong>ĐỊA CHỈ:</strong> {String(parsedData.address || 'aaa')}</p>
                                                        <p><strong>ĐỢT ĐẶT HÀNG:</strong> {orderPhaseStr || 'ĐỢT 1'}</p>
                                                        <p><strong>HẠNG MỤC:</strong> <span className="font-bold">SƠN NƯỚC</span></p>
                                                        <p><strong>NGƯỜI NHẬN HÀNG:</strong> {String(displayRecipient || 'aaa')}</p>
                                                    </div>

                                                    {/* Table */}
                                                    <table className="w-full border-collapse border border-black text-xs sm:text-sm">
                                                        <thead>
                                                            <tr className="bg-slate-100 text-black border-b border-black font-bold uppercase">
                                                                <th className="border border-black p-2 text-center w-10">STT</th>
                                                                <th className="border border-black p-2 text-left">Chủng loại vật tư sơn nước</th>
                                                                <th className="border border-black p-2 text-center w-28">Mã màu</th>
                                                                <th className="border border-black p-2 text-center w-20">ĐVT</th>
                                                                <th className="border border-black p-2 text-center w-20">Số lượng</th>
                                                                {!hidePrices && <th className="border border-black p-2 text-right w-28">Đơn giá</th>}
                                                                {!hidePrices && <th className="border border-black p-2 text-right w-32">Thành tiền</th>}
                                                                <th className="border border-black p-2 text-left w-32">Ghi chú</th>
                                                            </tr>
                                                        </thead>
                                                        <tbody>
                                                            {categories.length > 0 ? (
                                                                categories.map((cat, catIdx) => {
                                                                    let runningStt = 1;
                                                                    return (
                                                                        <React.Fragment key={catIdx}>
                                                                            <tr className="bg-slate-200/80 font-black border-y border-black">
                                                                                <td colSpan={hidePrices ? 6 : 8} className="p-2 text-left uppercase font-bold">
                                                                                    {cat.name}
                                                                                </td>
                                                                            </tr>
                                                                            {cat.items.map((item, itemIdx) => (
                                                                                <tr key={itemIdx} className="border-b border-black">
                                                                                    <td className="border border-black p-2 text-center">{runningStt++}</td>
                                                                                    <td className="border border-black p-2 font-bold">{item.name}</td>
                                                                                    <td className="border border-black p-2 text-center">{item.colorCode || '-'}</td>
                                                                                    <td className="border border-black p-2 text-center">{item.unit || '-'}</td>
                                                                                    <td className="border border-black p-2 text-center font-bold">{item.qty ? formatCurrency(item.qty).replace(' ₫', '') : '-'}</td>
                                                                                    {!hidePrices && <td className="border border-black p-2 text-right">{item.price ? formatCurrency(item.price) : '-'}</td>}
                                                                                    {!hidePrices && <td className="border border-black p-2 text-right font-bold">{formatCurrency(item.total)}</td>}
                                                                                    <td className="border border-black p-2 text-left text-xs">{item.note || '-'}</td>
                                                                                </tr>
                                                                            ))}
                                                                        </React.Fragment>
                                                                    );
                                                                })
                                                            ) : (
                                                                flatItems.map((item, itemIdx) => (
                                                                    <tr key={itemIdx} className="border-b border-black">
                                                                        <td className="border border-black p-2 text-center">{itemIdx + 1}</td>
                                                                        <td className="border border-black p-2 font-bold">{item.name}</td>
                                                                        <td className="border border-black p-2 text-center">{item.colorCode || '-'}</td>
                                                                        <td className="border border-black p-2 text-center">{item.unit || '-'}</td>
                                                                        <td className="border border-black p-2 text-center font-bold">{item.qty ? formatCurrency(item.qty).replace(' ₫', '') : '-'}</td>
                                                                        {!hidePrices && <td className="border border-black p-2 text-right">{item.price ? formatCurrency(item.price) : '-'}</td>}
                                                                        {!hidePrices && <td className="border border-black p-2 text-right font-bold">{formatCurrency(item.total)}</td>}
                                                                        <td className="border border-black p-2 text-left text-xs">{item.note || '-'}</td>
                                                                    </tr>
                                                                ))
                                                            )}
                                                        </tbody>
                                                        {!hidePrices && (
                                                            <tfoot className="border-t-2 border-black font-bold">
                                                                <tr>
                                                                    <td colSpan={5} className="border border-black p-2 text-right uppercase text-xs font-black">TỔNG TRƯỚC THUẾ:</td>
                                                                    <td colSpan={2} className="border border-black p-2 text-right font-black">{formatCurrency(subtotal)}</td>
                                                                    <td className="border border-black p-2"></td>
                                                                </tr>
                                                                <tr>
                                                                    <td colSpan={5} className="border border-black p-2 text-right uppercase text-xs font-black">THUẾ VAT (8%):</td>
                                                                    <td colSpan={2} className="border border-black p-2 text-right font-black">{formatCurrency(vat)}</td>
                                                                    <td className="border border-black p-2"></td>
                                                                </tr>
                                                                <tr className="bg-slate-100 font-black text-base">
                                                                    <td colSpan={5} className="border border-black p-2 text-right uppercase text-xs">TỔNG SAU THUẾ:</td>
                                                                    <td colSpan={2} className="border border-black p-2 text-right font-black text-blue-900">{formatCurrency(totalAfterTax)}</td>
                                                                    <td className="border border-black p-2"></td>
                                                                </tr>
                                                            </tfoot>
                                                        )}
                                                    </table>

                                                    {/* Signatures */}
                                                    <div className="mt-12 grid grid-cols-2 text-center text-sm font-bold print:mt-10">
                                                        <div>
                                                            <p className="uppercase font-bold">ĐẠI DIỆN KHÁCH HÀNG</p>
                                                            <p className="font-normal italic text-xs text-slate-600 mt-1">(Ký và ghi rõ họ tên)</p>
                                                        </div>
                                                        <div>
                                                            <p className="uppercase font-bold">NGƯỜI LẬP ĐƠN</p>
                                                            <p className="font-normal italic text-xs text-slate-600 mt-1">(Ký và ghi rõ họ tên)</p>
                                                            <p className="mt-16 font-bold">{printItem.created_by || currentUser?.full_name || 'Admin'}</p>
                                                        </div>
                                                    </div>
                                                </div>
                                            );
                                        }

                                        const docType = parsedData.docType || printItem.doc_type || 'DNTT';
                                        const isTTL = docType === 'TTL' || docType === 'DNTUCH';
                                        const dateParts = getPrintDateComponents(parsedData.date || printItem.created_at);
                                        const bankAccNum = String(parsedData.bankAccountNumber || '').trim().replace(/\s/g, '');
                                        const bankName = String(parsedData.bankName || '');
                                        const bankAccName = String(parsedData.bankAccountName || printItem.recipient || '');
                                        const displayProject = typeof parsedData.project === 'string' ? parsedData.project : (parsedData.project?.name || printItem.project_name || '-');
                                        const displayRecipient = typeof parsedData.recipient === 'string' ? parsedData.recipient : (parsedData.recipient?.name || printItem.recipient || '-');

                                        return (
                                            <div>
                                                {/* Alert Hồ sơ giải trình đính kèm (ẩn khi in ra giấy) */}
                                                {Array.isArray(parsedData.explanationFiles) && parsedData.explanationFiles.length > 0 && (
                                                    <div className="mb-6 p-4 bg-blue-50/90 border-2 border-blue-200 rounded-2xl flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 font-sans print:hidden shadow-sm">
                                                        <div className="flex items-center gap-3">
                                                            <div className="p-2.5 bg-blue-600 text-white rounded-xl shrink-0 shadow-sm">
                                                                <FileText size={20} />
                                                            </div>
                                                            <div>
                                                                <p className="font-black text-blue-950 text-sm">Hồ Sơ / File PDF Giải Trình Đính Kèm ({parsedData.explanationFiles.length} file)</p>
                                                                <p className="text-xs text-blue-800">Các trang giải trình đã được nạp sẵn ở bên dưới phiếu. Nhấn <strong>[In Phiếu & Giải Trình (A4)]</strong> để in toàn bộ một lần.</p>
                                                            </div>
                                                        </div>
                                                        <div className="flex flex-wrap items-center gap-2">
                                                            {parsedData.explanationFiles.map((file, idx) => (
                                                                <a
                                                                    key={idx}
                                                                    href={file.url}
                                                                    target="_blank"
                                                                    rel="noreferrer"
                                                                    className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-white border border-blue-300 rounded-xl text-xs font-bold text-blue-900 hover:bg-blue-100 transition shadow-sm"
                                                                    title={`Mở file gốc: ${file.name}`}
                                                                >
                                                                    <ExternalLink size={12} className="text-blue-500 shrink-0" />
                                                                    <span className="max-w-[140px] truncate">{file.name}</span>
                                                                </a>
                                                            ))}
                                                        </div>
                                                    </div>
                                                )}

                                                {/* Company Header */}
                                                <div className="flex justify-between items-start mb-8 print:mb-2">
                                                    <div className="text-center flex-1">
                                                        <h1 className="font-bold text-[17px] uppercase tracking-wide">
                                                            CÔNG TY TNHH TM XD TTNT QUỐC TẾ PHÚC KHANG
                                                        </h1>
                                                        <p className="text-[13px]">72/5 Trần Đình Xu, Phường Cô Giang, Q1, TP HCM</p>
                                                    </div>
                                                    {parsedData.paymentMethod === 'chuyen_khoan' && !isTTL && bankAccNum && bankName && (
                                                        <div className="flex flex-col items-center p-2 border-2 border-dashed border-blue-200 rounded-xl bg-blue-50/50 print:border print:border-black print:bg-transparent print:p-1 w-28">
                                                            <img 
                                                                src={`https://img.vietqr.io/image/${getBankCodeForQR(bankName)}-${bankAccNum}-compact2.png?amount=${printItem.total_amount || 0}&accountName=${encodeURIComponent(bankAccName)}`} 
                                                                alt="VietQR" 
                                                                className="w-full h-auto object-contain rounded bg-white"
                                                                onError={(e) => { e.target.onerror = null; e.target.style.display = 'none'; }}
                                                            />
                                                        </div>
                                                    )}
                                                </div>

                                                {/* Title & Date */}
                                                {isTTL ? (
                                                    <div className="text-center mb-6 print:mb-2 mt-4 print:mt-2">
                                                        <h2 className="text-2xl font-bold mb-2 uppercase">
                                                            {docType === 'TTL' ? 'THANH TOÁN LƯƠNG' : (docType === 'DNTUCH' ? 'ĐỀ NGHỊ TẠM ỨNG CƠ HỮU' : 'THANH TOÁN CƠ HỮU')}
                                                        </h2>
                                                        <div className="text-[14px]">
                                                            {`Ngày ${dateParts.day} Tháng ${dateParts.month} Năm ${dateParts.year}`}
                                                        </div>
                                                    </div>
                                                ) : (
                                                    <div className="text-center mb-6 print:mb-2">
                                                        <h2 className="text-2xl font-bold mb-2 uppercase">
                                                            {docType === 'DNTU' ? 'ĐỀ NGHỊ TẠM ỨNG' : 'ĐỀ NGHỊ THANH TOÁN'}
                                                        </h2>
                                                        <div className="text-[14px]">
                                                            {`Ngày ${dateParts.day} Tháng ${dateParts.month} Năm ${dateParts.year}`}
                                                        </div>
                                                    </div>
                                                )}

                                                {/* Metadata */}
                                                <div className="space-y-2 mb-6 print:mb-2">
                                                    {isTTL ? (
                                                        <>
                                                            <div className="flex border-b border-dotted border-gray-400 pb-1 w-full max-w-[400px]">
                                                                <span className="min-w-[120px]">Công trình:</span>
                                                                <span>{displayProject}</span>
                                                            </div>
                                                            <div className="flex border-b border-dotted border-gray-400 pb-1 w-full max-w-[400px]">
                                                                <span className="min-w-[120px]">Đối tượng:</span>
                                                                <span>{typeof parsedData.department === 'string' ? parsedData.department : displayRecipient}</span>
                                                            </div>
                                                            <div className="flex border-b border-dotted border-gray-400 pb-1 w-full max-w-[400px]">
                                                                <span className="min-w-[120px]">Ngày:</span>
                                                                <span>{`${dateParts.day}/${dateParts.month}/${dateParts.year}`}</span>
                                                            </div>
                                                        </>
                                                    ) : (
                                                        <>
                                                            <div className="flex border-b border-dotted border-gray-400 pb-1">
                                                                <span className="font-bold min-w-[120px]">Đối tượng:</span>
                                                                <span>{displayRecipient}</span>
                                                            </div>
                                                            <div className="flex border-b border-dotted border-gray-400 pb-1">
                                                                <span className="font-bold min-w-[120px]">Công trình:</span>
                                                                <span className="font-bold">{displayProject}</span>
                                                            </div>
                                                        </>
                                                    )}
                                                </div>

                                                {/* Content Table */}
                                                {isTTL ? (
                                                    <div className="overflow-x-auto print:overflow-visible">
                                                        <table className="w-full border-collapse border border-black mb-4 min-w-[900px] print:min-w-0">
                                                            <thead>
                                                                <tr>
                                                                    <th className="border border-black p-2 text-center w-12 font-bold">STT</th>
                                                                    <th className="border border-black p-2 text-center font-bold">Họ và Tên</th>
                                                                    <th className="border border-black p-2 text-center font-bold">Tên thụ hưởng</th>
                                                                    <th className="border border-black p-2 text-center w-36 font-bold">Số tài khoản</th>
                                                                    <th className="border border-black p-2 text-center w-32 font-bold">Ngân hàng</th>
                                                                    <th className="border border-black p-2 text-center w-32 font-bold">Số tiền</th>
                                                                    <th className="border border-black p-2 text-center w-32 font-bold">Ghi chú</th>
                                                                </tr>
                                                            </thead>
                                                            <tbody>
                                                                {Array.isArray(parsedData.items) && parsedData.items.map((item, index) => {
                                                                    const itemContent = typeof item?.content === 'object' ? (item.content?.name || JSON.stringify(item.content)) : String(item?.content || item?.name || '');
                                                                    const itemBankAccName = typeof item?.bankAccountName === 'object' ? (item.bankAccountName?.name || '') : String(item?.bankAccountName || '');
                                                                    const itemBankAccNum = String(item?.bankAccountNumber || '');
                                                                    const itemBankName = getDisplayBankName(item?.bankName);
                                                                    const itemNote = typeof item?.note === 'object' ? '' : String(item?.note || '');
                                                                    return (
                                                                        <tr key={index}>
                                                                            <td className="border border-black p-2 text-center">{index + 1}</td>
                                                                            <td className="border border-black p-2 whitespace-pre-wrap">{itemContent}</td>
                                                                            <td className="border border-black p-2 uppercase break-all">{itemBankAccName}</td>
                                                                            <td className="border border-black p-2 font-bold">{itemBankAccNum}</td>
                                                                            <td className="border border-black p-2">{itemBankName}</td>
                                                                            <td className="border border-black p-2 text-right font-medium">
                                                                                {item?.amount ? formatCurrency(item.amount) : '-'}
                                                                            </td>
                                                                            <td className="border border-black p-2">{itemNote}</td>
                                                                        </tr>
                                                                    );
                                                                })}
                                                                <tr>
                                                                    <td colSpan={5} className="border border-black p-2 font-bold text-center uppercase">Tổng cộng</td>
                                                                    <td className="border border-black p-2 font-bold text-right text-[16px]">
                                                                        {formatCurrency(printItem.total_amount)}
                                                                    </td>
                                                                    <td className="border border-black p-2"></td>
                                                                </tr>
                                                            </tbody>
                                                        </table>
                                                    </div>
                                                ) : (
                                                    <>
                                                        <div className="mb-2 print:mb-1 font-bold uppercase">
                                                            A. NỘI DUNG {docType === 'DNTU' ? 'TẠM ỨNG' : 'THANH TOÁN'}
                                                        </div>
                                                        <div className="overflow-x-auto print:overflow-visible">
                                                            <table className="w-full border-collapse border border-black mb-4 min-w-[650px] print:min-w-0">
                                                                <thead>
                                                                    <tr>
                                                                        <th className="border border-black p-2 text-center w-12 font-bold">STT</th>
                                                                        <th className="border border-black p-2 text-center font-bold">Nội dung</th>
                                                                        <th className="border border-black p-2 text-center w-36 font-bold">Thành tiền</th>
                                                                        <th className="border border-black p-2 text-center w-36 font-bold">Ghi chú</th>
                                                                    </tr>
                                                                </thead>
                                                                <tbody>
                                                                    {(!Array.isArray(parsedData.items) || parsedData.items.length === 0) ? (
                                                                        <tr>
                                                                            <td className="border border-black p-2 text-center">1</td>
                                                                            <td className="border border-black p-2 whitespace-pre-wrap">
                                                                                {String(printItem.title || printItem.notes || (printItem.recipient ? `Thanh toán cho ${printItem.recipient}` : 'Chi phí'))}
                                                                            </td>
                                                                            <td className="border border-black p-2 text-right font-medium">
                                                                                {formatCurrency(printItem.total_amount)}
                                                                            </td>
                                                                            <td className="border border-black p-2"></td>
                                                                        </tr>
                                                                    ) : (
                                                                        parsedData.items.map((item, index) => {
                                                                            const itemContent = typeof item?.content === 'object' ? (item.content?.name || JSON.stringify(item.content)) : String(item?.content || item?.name || '');
                                                                            const itemNote = typeof item?.note === 'object' ? '' : String(item?.note || '');
                                                                            return (
                                                                                <tr key={index}>
                                                                                    <td className="border border-black p-2 text-center">{index + 1}</td>
                                                                                    <td className="border border-black p-2 whitespace-pre-wrap">{itemContent}</td>
                                                                                    <td className="border border-black p-2 text-right font-medium">
                                                                                        {item?.amount ? formatCurrency(item.amount) : '-'}
                                                                                    </td>
                                                                                    <td className="border border-black p-2">{itemNote}</td>
                                                                                </tr>
                                                                            );
                                                                        })
                                                                    )}
                                                                    <tr>
                                                                        <td colSpan={2} className="border border-black p-2 font-bold text-center">Tổng cộng</td>
                                                                        <td className="border border-black p-2 font-bold text-right text-[16px]">
                                                                            {formatCurrency(printItem.total_amount)}
                                                                        </td>
                                                                        <td className="border border-black p-2"></td>
                                                                    </tr>
                                                                </tbody>
                                                            </table>
                                                        </div>
                                                    </>
                                                )}

                                                {/* Written Amount & Payment Method - Hide for TTL/DNTUCH */}
                                                {!isTTL && (
                                                    <>
                                                        <div className="mb-6 print:mb-2 mt-4 print:mt-1">
                                                            <span className="font-bold italic">Bằng chữ: </span>
                                                            <span className="italic font-medium">{docSoTiengViet(Number(printItem.total_amount) || 0)}</span>
                                                        </div>

                                                        <div className="mb-2 print:mb-1 font-bold">B. HÌNH THỨC NHẬN TIỀN</div>
                                                        <div className="flex gap-8 mb-4 print:mb-2 ml-4">
                                                            <div className="flex items-center gap-2">
                                                                <div className="w-4 h-4 border border-black flex justify-center items-center">
                                                                    {parsedData.paymentMethod === 'tien_mat' ? '✓' : ''}
                                                                </div>
                                                                <span>Tiền mặt</span>
                                                            </div>
                                                            <div className="flex items-center gap-2">
                                                                <div className="w-4 h-4 border border-black flex justify-center items-center">
                                                                    {parsedData.paymentMethod === 'chuyen_khoan' ? '✓' : ''}
                                                                </div>
                                                                <span>Chuyển khoản</span>
                                                            </div>
                                                        </div>

                                                        {parsedData.paymentMethod === 'chuyen_khoan' && (
                                                            <div className="overflow-x-auto print:overflow-visible">
                                                                <table className="w-full border-collapse border border-black mb-4 print:mb-2 min-w-[650px] print:min-w-0">
                                                                    <thead>
                                                                        <tr className="font-bold text-center">
                                                                            <th className="border border-black p-2 w-1/4">Tên chủ tài khoản</th>
                                                                            <th className="border border-black p-2 w-1/4">Số tài khoản</th>
                                                                            <th className="border border-black p-2 w-1/4">Ngân hàng</th>
                                                                            <th className="border border-black p-2 w-1/4">Chi nhánh</th>
                                                                        </tr>
                                                                    </thead>
                                                                    <tbody>
                                                                        <tr className="text-center">
                                                                            <td className="border border-black p-2 break-all uppercase">{bankAccName || '-'}</td>
                                                                            <td className="border border-black p-2 font-bold">{bankAccNum || '-'}</td>
                                                                            <td className="border border-black p-2">{getDisplayBankName(bankName)}</td>
                                                                            <td className="border border-black p-2">{String(parsedData.bankBranch || '-')}</td>
                                                                        </tr>
                                                                    </tbody>
                                                                </table>
                                                            </div>
                                                        )}
                                                    </>
                                                )}

                                                {/* Signatures Block */}
                                                <div>
                                                    <div className="grid grid-cols-4 gap-2 text-center font-bold text-[14px] mt-8 print:mt-2">
                                                        {(() => {
                                                            const creatorUsername = printItem.created_by || currentUser?.username;
                                                            const creator = (currentUser?.username === creatorUsername ? currentUser : usersList?.find(u => u.username === creatorUsername)) || null;
                                                            const isAdmin = creator?.role?.toUpperCase() === 'ADMIN' || creatorUsername === 'admin' || creatorUsername?.toUpperCase() === 'ADMIN';
                                                            const roleLabel = docType === 'TTL' ? 'CHT' : 'NGƯỜI ĐỀ NGHỊ';

                                                            if (isAdmin && creatorUsername === 'admin') {
                                                                return (
                                                                    <div className="flex flex-col items-center">
                                                                        <div>{roleLabel}</div>
                                                                        <div className="h-24 signature-wrapper flex items-center justify-center"></div>
                                                                    </div>
                                                                );
                                                            }

                                                            const fullName = typeof creator?.name === 'string' ? creator.name : (typeof creator?.full_name === 'string' ? creator.full_name : '');
                                                            const sigName = fullName ? fullName.trim().split(' ').pop() : '';

                                                            return (
                                                                <div className="flex flex-col items-center">
                                                                    <div>{roleLabel}</div>
                                                                    <div className="h-24 signature-wrapper flex items-center justify-center">
                                                                        {creator?.signature_url ? (
                                                                            <img src={creator.signature_url} className="h-20 object-contain mix-blend-multiply" style={{ filter: 'grayscale(100%) contrast(300%) brightness(130%)' }} alt="Chữ ký" />
                                                                        ) : sigName ? (
                                                                            <div className="signature-text font-['Allura',_cursive] text-4xl text-blue-700 italic opacity-80" style={{ transform: 'rotate(-5deg)' }}>
                                                                                {sigName}
                                                                            </div>
                                                                        ) : null}
                                                                    </div>
                                                                    {fullName && <div className="font-medium">{fullName}</div>}
                                                                </div>
                                                            );
                                                        })()}
                                                        <div className="flex flex-col items-center">
                                                            <div>QS</div>
                                                            <div className="h-24 signature-wrapper flex items-center justify-center">
                                                                {parsedData.qs_signature ? (
                                                                    <img src={parsedData.qs_signature} className="h-20 object-contain mix-blend-multiply" style={{ filter: 'grayscale(100%) contrast(300%) brightness(130%)' }} alt="Chữ ký QS" />
                                                                ) : parsedData.qs_name ? (
                                                                    <div className="signature-text font-['Allura',_cursive] text-4xl text-blue-700 italic opacity-80" style={{ transform: 'rotate(-5deg)' }}>
                                                                        {String(parsedData.qs_name).trim().split(' ').pop()}
                                                                    </div>
                                                                ) : null}
                                                            </div>
                                                            {parsedData.qs_name && <div className="font-medium">{String(parsedData.qs_name)}</div>}
                                                        </div>
                                                        <div className="flex flex-col items-center">
                                                            <div>THỦ QUỸ</div>
                                                            <div className="h-24"></div>
                                                        </div>
                                                        <div className="flex flex-col items-center">
                                                            <div>GIÁM ĐỐC</div>
                                                            <div className="h-24"></div>
                                                        </div>
                                                    </div>
                                                    {!isTTL && <div className="h-24"></div>}
                                                </div>
                                            </div>
                                        );
                                    })()}
                                </div>

                                {/* Các trang tài liệu / file PDF giải trình đính kèm hiển thị ngay bên dưới và in kèm 1 lần */}
                                <ExplanationDocViewer files={printItem.parsed?.explanationFiles || []} />
                            </div>
                        </ErrorBoundary>
                    </div>
                </div>
    ) : null;

    // Chế độ chỉ xem: đưa cửa sổ phiếu ra ngoài trang hiện tại, và khi in chỉ in phiếu
    if (printOnly) {
        if (!printModal || typeof document === 'undefined') return null;
        return createPortal(
            <div className="dntt-print-portal">
                <style>{`@media print { body > *:not(.dntt-print-portal) { display: none !important; } }`}</style>
                {printModal}
            </div>,
            document.body
        );
    }

    return (
        <div className="w-full animate-in fade-in duration-500">
            <header className="mb-8 flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 print:hidden">
                <div>
                    <h2 className="text-2xl font-bold text-slate-800 flex items-center gap-2">
                        <FileSignature className="text-blue-600" /> Lập DNTT & Phê Duyệt
                    </h2>
                    <p className="text-slate-500 text-sm mt-1">Tạo, theo dõi và phê duyệt các đề nghị thanh toán/tạm ứng.</p>
                </div>
                <div className="flex flex-wrap gap-2 w-full sm:w-auto justify-start sm:justify-end">
                    <button 
                        onClick={() => { if (editingId) resetDnttForm(); setView('list'); }}
                        className={`px-4 py-2 rounded-lg font-bold transition ${view === 'list' ? 'bg-slate-800 text-white shadow-lg' : 'bg-white border text-slate-600 hover:bg-slate-50'}`}
                    >
                        Danh sách phiếu
                    </button>
                    <button 
                        onClick={() => { if (view !== 'create' || editingId) resetDnttForm(); setView('create'); }}
                        className={`px-4 py-2 rounded-lg font-bold transition ${view === 'create' ? 'bg-blue-600 text-white shadow-lg' : 'bg-white border text-blue-600 hover:bg-blue-50'}`}
                    >
                        Tạo phiếu mới
                    </button>
                </div>
            </header>

            {view === 'create' ? (
                <div className={`bg-white p-4 sm:p-8 md:p-12 shadow-lg rounded-xl font-['Times_New_Roman',_serif] text-[17px] text-black border border-slate-200 w-full max-w-[1250px] mx-auto overflow-x-auto custom-scrollbar print:hidden`}>
                    <div className="text-center mb-8 px-2"><h1 className="font-bold text-sm sm:text-[17px] uppercase tracking-wide leading-relaxed">CÔNG TY TNHH TM XD TTNT QUỐC TẾ PHÚC KHANG</h1><p className="text-xs sm:text-sm mt-1">72/5 Trần Đình Xu, Phường Cô Giang, Q1, TP HCM</p></div>
                    
                    <div className="mb-6 flex flex-col sm:flex-row gap-3 sm:gap-6 bg-white p-3 rounded-xl border border-slate-200 w-full shadow-sm mx-auto items-start sm:items-center justify-center">
                        <label className="flex items-center gap-2 cursor-pointer font-bold text-slate-700 font-sans text-sm sm:text-base">
                            <input type="radio" name="docType" value="DNTT" checked={dnttData.docType === 'DNTT'} onChange={handleDnttChange} className="w-4 h-4 text-blue-600 focus:ring-blue-500" /> 
                            Đề nghị thanh toán (DNTT)
                        </label>
                        <label className="flex items-center gap-2 cursor-pointer font-bold text-slate-700 font-sans text-sm sm:text-base">
                            <input type="radio" name="docType" value="DNTU" checked={dnttData.docType === 'DNTU'} onChange={handleDnttChange} className="w-4 h-4 text-blue-600 focus:ring-blue-500" /> 
                            Đề nghị tạm ứng (DNTƯ)
                        </label>
                        <label className="flex items-center gap-2 cursor-pointer font-bold text-slate-700 font-sans text-sm sm:text-base">
                            <input type="radio" name="docType" value="DNTUCH" checked={dnttData.docType === 'DNTUCH'} onChange={handleDnttChange} className="w-4 h-4 text-blue-600 focus:ring-blue-500" /> 
                            Đề nghị tạm ứng cơ hữu (DNTUCH)
                        </label>
                    </div>

                    <div className="text-center mb-6">
                        <h2 className="text-xl sm:text-2xl font-bold mb-2 uppercase">{dnttData.docType === 'DNTT' ? 'ĐỀ NGHỊ THANH TOÁN' : (dnttData.docType === 'TTL' || dnttData.docType === 'DNTUCH') ? 'ĐỀ NGHỊ TẠM ỨNG CƠ HỮU' : 'ĐỀ NGHỊ TẠM ỨNG'}</h2>
                        <div className="flex justify-center items-center text-sm gap-1 flex-wrap">
                            <span>Ngày</span><input type="text" value={new Date(dnttData.date).getDate().toString().padStart(2, '0')} readOnly className="w-8 text-center outline-none border-b border-dotted border-gray-400 bg-transparent" />
                            <span>Tháng</span><input type="text" value={(new Date(dnttData.date).getMonth() + 1).toString().padStart(2, '0')} readOnly className="w-8 text-center outline-none border-b border-dotted border-gray-400 bg-transparent" />
                            <span>Năm</span><input type="text" value={new Date(dnttData.date).getFullYear()} readOnly className="w-12 text-center outline-none border-b border-dotted border-gray-400 bg-transparent" />
                            <input type="date" name="date" value={dnttData.date} onChange={handleDnttChange} className="ml-2 w-5 h-5 cursor-pointer opacity-50 hover:opacity-100 transition" />
                        </div>
                    </div>
                    <div className="space-y-2 mb-4">
                        <div className="flex">
                            <span className="whitespace-nowrap mr-2 font-bold">Đối tượng: <span className="text-red-500">*</span></span>
                            <input 
                                type="text" 
                                name="recipient" 
                                value={dnttData.recipient} 
                                onChange={handleDnttChange} 
                                list="project-recipients-list"
                                className="flex-1 border-b border-dotted border-gray-400 outline-none bg-transparent" 
                                placeholder="Nhập hoặc chọn đối tượng..."
                            />
                            <datalist id="project-recipients-list">
                                {suggestedRecipients.map(r => (
                                    <option key={r} value={r} />
                                ))}
                            </datalist>
                        </div>
                        <div className="flex"><span className="whitespace-nowrap mr-2 font-bold">Công trình:</span>
                            <div className="flex-1 border-b border-dotted border-gray-400 relative group">
                                <input type="text" value={dnttData.project} readOnly className="w-full outline-none bg-transparent cursor-pointer font-bold text-blue-700" placeholder="Chọn công trình..." />
                                <select name="project" value={dnttData.project} onChange={handleDnttChange} className="absolute inset-0 opacity-0 cursor-pointer w-full">
                                    <option value="">-- Chọn công trình --</option>
                                    {projects.map(p => {
                                        const isCompleted = p.status === 'Finish';
                                        const isCurrentProject = dnttData.project === p.name;
                                        return (
                                            <option key={p.name} value={p.name} disabled={isCompleted && !isCurrentProject}>
                                                {p.name} {isCompleted ? ' (FINISH - ĐÃ KHÓA)' : ''}
                                            </option>
                                        );
                                    })}
                                </select>
                            </div>
                        </div>
                    </div>
                    <div className="mb-2 font-bold uppercase">A. NỘI DUNG {dnttData.docType === 'DNTT' ? 'THANH TOÁN' : (dnttData.docType === 'TTL' || dnttData.docType === 'DNTUCH') ? 'TẠM ỨNG CƠ HỮU' : 'TẠM ỨNG'}</div>
                    <div className="overflow-x-auto">
                        <table className="w-full border-collapse border border-black mb-2 min-w-[650px]">
                            <thead>
                                {(dnttData.docType === 'TTL' || dnttData.docType === 'DNTUCH') ? (
                                    <tr className="bg-slate-50">
                                        <th className="border border-black p-1 text-center w-12">STT</th>
                                        <th className="border border-black p-1 text-center">Tên đối tượng</th>
                                        <th className="border border-black p-1 text-center w-32">Thành tiền</th>
                                        <th className="border border-black p-1 text-center">Tên TK</th>
                                        <th className="border border-black p-1 text-center w-32">Số TK</th>
                                        <th className="border border-black p-1 text-center w-24">Ngân hàng</th>
                                        <th className="border border-black p-1 text-center w-32">Ghi chú</th>
                                    </tr>
                                ) : (
                                    <tr className="bg-slate-50"><th className="border border-black p-1 text-center w-12">STT</th><th className="border border-black p-1 text-center">Nội dung</th><th className="border border-black p-1 text-center w-32">Thành tiền</th><th className="border border-black p-1 text-center w-20">Ghi chú</th></tr>
                                )}
                            </thead>
                            <tbody>
                                {dnttData.items.map((item, index) => (
                                    <tr key={item.id} className="group/row">
                                        <td className="border border-black p-1 text-center">{index + 1}</td>

                                        <td className="border border-black p-1"><textarea value={item.content} onChange={(e) => handleDnttItemChange(index, 'content', e.target.value)} className="w-full outline-none bg-transparent resize-y min-h-[40px] p-1" placeholder={(dnttData.docType === 'TTL' || dnttData.docType === 'DNTUCH') ? "Tên đối tượng..." : "Nhập chi tiết..."} /></td>
                                        <td className="border border-black p-1"><input type="text" value={item.amount ? formatCurrency(item.amount) : ''} onChange={(e) => handleDnttItemChange(index, 'amount', Math.max(0, parseVietnameseNumber(e.target.value) || 0))} className="w-full outline-none text-right bg-transparent font-medium" placeholder="0" /></td>
                                        {(dnttData.docType === 'TTL' || dnttData.docType === 'DNTUCH') ? (
                                            <>
                                                <td className="border border-black p-1"><input type="text" value={item.bankAccountName || ''} onChange={(e) => handleDnttItemChange(index, 'bankAccountName', e.target.value)} className="w-full outline-none bg-transparent uppercase" placeholder="TÊN TK" /></td>
                                                <td className="border border-black p-1"><input type="text" value={item.bankAccountNumber || ''} onChange={(e) => handleDnttItemChange(index, 'bankAccountNumber', e.target.value)} className="w-full outline-none bg-transparent font-bold" placeholder="SỐ TK" /></td>
                                                <td className="border border-black p-1">
                                                    <input type="text" list={`bank-list-ttl-${index}`} value={item.bankName || ''} onChange={(e) => handleDnttItemChange(index, 'bankName', e.target.value)} className="w-full outline-none bg-transparent text-[13px] text-slate-700" placeholder="-- NH --" />
                                                    <datalist id={`bank-list-ttl-${index}`}>
                                                        {BANK_OPTIONS.map(b => <option key={b.value} value={b.label} />)}
                                                    </datalist>
                                                </td>
                                                <td className="border border-black p-1 relative">
                                                    <div className="flex items-center gap-1">
                                                        <input type="text" value={item.note || ''} onChange={(e) => handleDnttItemChange(index, 'note', e.target.value)} className="w-full outline-none bg-transparent" placeholder="Ghi chú" />
                                                        <button onClick={() => removeDnttItem(index)} className="text-red-400 hover:text-red-600 opacity-0 group-hover/row:opacity-100 flex-shrink-0"><X size={16} /></button>
                                                    </div>
                                                </td>
                                            </>
                                        ) : (
                                            <td className="border border-black p-1 relative">
                                                <div className="flex items-center gap-1">
                                                    <input type="text" value={item.note || ''} onChange={(e) => handleDnttItemChange(index, 'note', e.target.value)} className="w-full outline-none bg-transparent" />
                                                    <button onClick={() => removeDnttItem(index)} className="text-red-400 hover:text-red-600 opacity-0 group-hover/row:opacity-100 flex-shrink-0"><X size={16} /></button>
                                                </div>
                                            </td>
                                        )}
                                    </tr>
                                ))}
                                <tr><td colSpan={(dnttData.docType === 'TTL' || dnttData.docType === 'DNTUCH') ? 7 : 4} className="border border-black p-1 text-center bg-gray-50 hover:bg-gray-100 cursor-pointer text-blue-600 transition font-sans" onClick={addDnttItem}>+ Thêm {(dnttData.docType === 'TTL' || dnttData.docType === 'DNTUCH') ? 'đối tượng' : 'dòng chi phí'}</td></tr>
                                <tr><td colSpan={2} className="border border-black p-1 font-bold text-center">Tổng cộng</td><td className="border border-black p-1 font-bold text-right text-base">{dnttTotalAmount > 0 ? formatCurrency(dnttTotalAmount) : '-'}</td><td colSpan={(dnttData.docType === 'TTL' || dnttData.docType === 'DNTUCH') ? 4 : 1} className="border border-black p-1"></td></tr>
                            </tbody>
                        </table>
                    </div>
                    <div className="mb-6"><span className="font-bold italic">Bằng chữ: </span><span className="italic font-medium">{docSoTiengViet(dnttTotalAmount)}</span></div>
                    {(dnttData.docType !== 'TTL' && dnttData.docType !== 'DNTUCH') && (
                        <>
                            <div className="mb-2 font-bold">B. HÌNH THỨC NHẬN TIỀN</div>
                            <div className="flex gap-8 mb-4 ml-4">
                                <label className="flex items-center gap-2 cursor-pointer"><div className={`w-4 h-4 border border-black flex justify-center items-center ${dnttData.paymentMethod === 'tien_mat' ? 'bg-black text-white' : 'text-transparent'}`}><span className="text-[10px] pb-0.5 font-sans">x</span></div><input type="radio" name="paymentMethod" value="tien_mat" checked={dnttData.paymentMethod === 'tien_mat'} onChange={handleDnttChange} className="hidden" /> Tiền mặt</label>
                                <label className="flex items-center gap-2 cursor-pointer"><div className={`w-4 h-4 border border-black flex justify-center items-center ${dnttData.paymentMethod === 'chuyen_khoan' ? 'bg-black text-white' : 'text-transparent'}`}><span className="text-[10px] pb-0.5 font-sans">x</span></div><input type="radio" name="paymentMethod" value="chuyen_khoan" checked={dnttData.paymentMethod === 'chuyen_khoan'} onChange={handleDnttChange} className="hidden" /> Chuyển khoản</label>
                            </div>
                            <div className="overflow-x-auto">
                                <table className={`w-full border-collapse border border-black mb-4 ${dnttData.paymentMethod === 'tien_mat' ? 'opacity-30' : ''} min-w-[650px]`}>
                                    <thead><tr className="bg-slate-50 text-center font-bold"><th className="border border-black p-1 w-1/4">Tên chủ tài khoản</th><th className="border border-black p-1 w-1/4">Số tài khoản</th><th className="border border-black p-1 w-1/4">Ngân hàng</th><th className="border border-black p-1 w-1/4">Chi nhánh</th></tr></thead>
                                    <tbody><tr><td className="border border-black p-1"><textarea name="bankAccountName" value={dnttData.bankAccountName} onChange={handleDnttChange} className="w-full outline-none bg-transparent text-center uppercase resize-none text-sm font-medium py-1 break-all" placeholder="NGUYEN VAN A" rows={2} /></td><td className="border border-black p-1"><input type="text" name="bankAccountNumber" value={dnttData.bankAccountNumber} onChange={handleDnttChange} className="w-full outline-none bg-transparent text-center font-sans font-bold" placeholder="123456789" /></td><td className="border border-black p-1">
                                        <input type="text" list="bank-list-dntt" name="bankName" value={dnttData.bankName} onChange={handleDnttChange} className="w-full outline-none bg-transparent text-center text-[13px] text-slate-700" placeholder="-- Chọn / Nhập NH --" />
                                        <datalist id="bank-list-dntt">
                                            {BANK_OPTIONS.map(b => <option key={b.value} value={b.label} />)}
                                        </datalist>
                                    </td><td className="border border-black p-1"><input type="text" name="bankBranch" value={dnttData.bankBranch} onChange={handleDnttChange} className="w-full outline-none bg-transparent text-center" /></td></tr></tbody>
                                </table>
                            </div>
                            {dnttData.paymentMethod === 'chuyen_khoan' && dnttData.bankAccountNumber && dnttData.bankName && (
                                <div className="flex justify-center mb-8">
                                    <div className="flex flex-col items-center p-4 border-2 border-dashed border-blue-200 rounded-2xl bg-blue-50/50">
                                        <p className="font-bold text-sm mb-2 text-blue-800">Mã QR Thanh Toán Tự Động (VietQR)</p>
                                        <img 
                                            src={`https://img.vietqr.io/image/${getBankCodeForQR(dnttData.bankName)}-${String(dnttData.bankAccountNumber || '').trim().replace(/\s/g, '')}-compact2.png?amount=${dnttTotalAmount}&accountName=${encodeURIComponent(dnttData.bankAccountName || '')}`} 
                                            alt="VietQR Preview" 
                                            className="w-48 h-48 object-contain rounded-xl bg-white shadow-sm"
                                            onError={(e) => { e.target.onerror = null; e.target.style.display = 'none'; }}
                                        />
                                        <p className="text-xs text-slate-500 mt-2 italic">*Mã QR sẽ tự động đính kèm vào phiếu in để kế toán quét thanh toán.</p>
                                    </div>
                                </div>
                            )}
                        </>
                    )}
                    <div className="grid grid-cols-4 gap-2 text-center font-bold font-sans mt-8">
                        {(() => {
                            const isAdmin = formCreator?.role?.toUpperCase() === 'ADMIN' || formCreator?.username === 'admin' || formCreator?.username?.toUpperCase() === 'ADMIN';
                            const roleLabel = dnttData.docType === 'TTL' ? 'CHT' : 'NGƯỜI ĐỀ NGHỊ';

                            if (isAdmin && formCreator?.username === 'admin') {
                                return (
                                    <div className="flex flex-col items-center">
                                        <div>{roleLabel}</div>
                                        <div className="h-24 flex items-center justify-center"></div>
                                    </div>
                                );
                            }

                            const fullName = formCreator?.name || formCreator?.full_name || '';
                            const sigName = fullName ? fullName.trim().split(' ').pop() : '';

                            return (
                                <div className="flex flex-col items-center">
                                    <div>{roleLabel}</div>
                                    <div className="h-24 flex items-center justify-center">
                                        {formCreator?.signature_url ? (
                                            <img src={formCreator.signature_url} className="h-20 object-contain mix-blend-multiply" style={{ filter: 'grayscale(100%) contrast(300%) brightness(130%)' }} alt="Chữ ký" />
                                        ) : sigName ? (
                                            <div className="font-['Allura',_cursive] text-4xl text-blue-700 italic opacity-80" style={{ transform: 'rotate(-5deg)' }}>
                                                {sigName}
                                            </div>
                                        ) : null}
                                    </div>
                                    {fullName && <div className="font-medium text-sm">{fullName}</div>}
                                </div>
                            );
                        })()}
                        <div className="flex flex-col items-center">
                            <div>QS</div>
                            <div className="h-24"></div>
                        </div>
                        <div className="flex flex-col items-center">
                            <div>THỦ QUỸ</div>
                            <div className="h-24"></div>
                        </div>
                        <div className="flex flex-col items-center">
                            <div>GIÁM ĐỐC</div>
                            <div className="h-24"></div>
                        </div>
                    </div>

                    {/* File PDF / Hồ sơ giải trình đính kèm */}
                    <div className="mt-8 pt-6 border-t-2 border-dashed border-slate-200 font-sans">
                        <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3 mb-3">
                            <div>
                                <h4 className="text-sm font-black text-slate-800 uppercase flex items-center gap-2">
                                    <FileText className="text-red-500" size={18} />
                                    File PDF / Hồ sơ giải trình đính kèm
                                </h4>
                                <p className="text-xs text-slate-500 mt-0.5">
                                    Đính kèm file PDF giải trình, bảng kê hoặc hóa đơn để kế toán in kèm phiếu
                                </p>
                            </div>
                            <label className={`cursor-pointer bg-blue-50 hover:bg-blue-100 text-blue-600 font-bold px-4 py-2.5 rounded-xl border border-blue-200 transition flex items-center gap-2 text-sm shadow-sm shrink-0 ${isUploadingExplanation ? 'opacity-60 cursor-not-allowed' : ''}`}>
                                {isUploadingExplanation ? (
                                    <>
                                        <div className="w-4 h-4 border-2 border-blue-600 border-t-transparent rounded-full animate-spin"></div>
                                        <span>Đang tải lên...</span>
                                    </>
                                ) : (
                                    <>
                                        <Plus size={16} />
                                        <span>Thêm file PDF giải trình</span>
                                    </>
                                )}
                                <input 
                                    type="file" 
                                    multiple 
                                    accept="application/pdf,image/*" 
                                    className="hidden" 
                                    disabled={isUploadingExplanation}
                                    onChange={handleExplanationFilesUpload} 
                                />
                            </label>
                        </div>

                        {/* File list */}
                        {Array.isArray(dnttData.explanationFiles) && dnttData.explanationFiles.length > 0 ? (
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 mt-3">
                                {dnttData.explanationFiles.map((file, fIdx) => (
                                    <div key={fIdx} className="flex items-center justify-between p-3 bg-slate-50 border border-slate-200 rounded-xl text-xs hover:bg-slate-100/80 transition">
                                        <div className="flex items-center gap-2.5 overflow-hidden mr-2">
                                            <FileText size={18} className="text-red-500 shrink-0"/>
                                            <div className="overflow-hidden">
                                                <p className="font-bold text-slate-800 truncate" title={file.name}>{file.name}</p>
                                                {file.size ? <p className="text-[10px] text-slate-400 font-medium">{formatFileSize(file.size)}</p> : null}
                                            </div>
                                        </div>
                                        <div className="flex items-center gap-1.5 shrink-0">
                                            <a 
                                                href={file.url} 
                                                target="_blank" 
                                                rel="noopener noreferrer" 
                                                className="px-2.5 py-1.5 bg-blue-50 text-blue-600 font-bold rounded-lg hover:bg-blue-100 transition text-[11px] flex items-center gap-1"
                                            >
                                                Xem / In
                                            </a>
                                            <button 
                                                type="button" 
                                                onClick={() => handleRemoveExplanationFile(fIdx)} 
                                                className="p-1.5 text-slate-400 hover:text-red-500 rounded-lg hover:bg-red-50 transition"
                                                title="Xóa file"
                                            >
                                                <X size={15}/>
                                            </button>
                                        </div>
                                    </div>
                                ))}
                            </div>
                        ) : (
                            <div className="p-4 border border-dashed border-slate-200 rounded-xl bg-slate-50/60 text-center">
                                <p className="text-xs text-slate-400 italic">Chưa có file PDF giải trình nào được đính kèm.</p>
                            </div>
                        )}
                    </div>

                    {formError && (
                        <div className="mb-4 p-4 bg-red-50 border border-red-200 rounded-xl text-red-600 font-bold flex items-center gap-2 animate-in slide-in-from-bottom-2">
                            <AlertCircle size={20} /> {formError}
                        </div>
                    )}

                    <div className="flex flex-col sm:flex-row gap-2 font-sans border-t pt-6">
                        <button onClick={() => {
                            setView('list');
                            setEditingId(null);
                        }} className="px-6 py-2.5 rounded-xl font-bold transition bg-slate-100 text-slate-600 hover:bg-slate-200 w-full sm:flex-1">
                            Hủy bỏ
                        </button>
                        <button onClick={handleSubmit} disabled={isLoading} className="bg-blue-600 text-white font-bold py-2.5 px-6 rounded-xl shadow-lg hover:bg-blue-700 transition w-full sm:flex-1 flex items-center justify-center gap-2">
                            <Send size={18} /> {isDirectEditForm ? 'LƯU THAY ĐỔI' : 'LƯU & GỬI DUYỆT'}
                        </button>
                    </div>
                </div>
            ) : (
                <div className="space-y-6 print:hidden">
                    <div className="flex flex-wrap md:flex-nowrap border-b border-slate-200 bg-slate-100 p-1 rounded-2xl w-full md:w-fit">
                        <button 
                            onClick={() => setFilter('active')}
                            className={`px-6 py-2.5 rounded-xl text-sm font-bold transition ${filter === 'active' ? 'bg-white text-blue-600 shadow-sm' : 'text-slate-500 hover:text-slate-700'}`}
                        >
                            Đang xử lý ({dnttList.filter(d => ![STATUSES.APPROVED, STATUSES.PAID, STATUSES.ACCOUNTED, STATUSES.REJECTED].includes(d.status)).length})
                        </button>
                        <button 
                            onClick={() => setFilter('approved')}
                            className={`px-6 py-2.5 rounded-xl text-sm font-bold transition ${filter === 'approved' ? 'bg-white text-amber-600 shadow-sm' : 'text-slate-500 hover:text-slate-700'}`}
                        >
                            Chờ chi tiền {dnttList.filter(d => d.status === STATUSES.APPROVED).length > 0 ? (
                                <span className="ml-1 px-2 py-0.5 bg-amber-500 text-white rounded-full text-xs animate-pulse">
                                    {dnttList.filter(d => d.status === STATUSES.APPROVED).length}
                                </span>
                            ) : '(0)'}
                        </button>
                        <button 
                            onClick={() => setFilter('paid')}
                            className={`px-6 py-2.5 rounded-xl text-sm font-bold transition ${filter === 'paid' ? 'bg-white text-indigo-600 shadow-sm' : 'text-slate-500 hover:text-slate-700'}`}
                        >
                            Chờ hạch toán {dnttList.filter(d => d.status === STATUSES.PAID).length > 0 ? (
                                <span className="ml-1 px-2 py-0.5 bg-red-500 text-white rounded-full text-xs animate-pulse">
                                    {dnttList.filter(d => d.status === STATUSES.PAID).length}
                                </span>
                            ) : '(0)'}
                        </button>
                        <button 
                            onClick={() => setFilter('accounted')}
                            className={`px-6 py-2.5 rounded-xl text-sm font-bold transition ${filter === 'accounted' ? 'bg-white text-slate-600 shadow-sm' : 'text-slate-500 hover:text-slate-700'}`}
                        >
                            Đã hoàn tất ({dnttList.filter(d => d.status === STATUSES.ACCOUNTED).length})
                        </button>
                        <button 
                            onClick={() => setFilter('rejected')}
                            className={`px-6 py-2.5 rounded-xl text-sm font-bold transition ${filter === 'rejected' ? 'bg-white text-rose-600 shadow-sm' : 'text-slate-500 hover:text-slate-700'}`}
                        >
                            Bị từ chối ({dnttList.filter(d => d.status === STATUSES.REJECTED).length})
                        </button>
                    </div>

                    {/* Search Bar */}
                    <div className="bg-white p-4 rounded-3xl shadow-sm border border-slate-200 flex flex-col md:flex-row gap-4">
                        <div className="flex-1 relative">
                            <Search className="absolute left-4 top-3.5 text-slate-400" size={18} />
                            <input 
                                type="text"
                                placeholder="Tìm theo tên công trình, người nhận, số tiền, nội dung..."
                                value={searchTerm}
                                onChange={(e) => setSearchTerm(e.target.value)}
                                className="w-full bg-slate-50 border-2 border-slate-100 rounded-2xl pl-12 pr-4 py-3 text-sm font-bold outline-none focus:border-blue-500 focus:bg-white transition"
                            />
                        </div>
                    </div>

                    <div className="grid grid-cols-1 gap-4">
                        {filteredList.length === 0 ? (
                            <div className="bg-white p-12 text-center rounded-2xl border border-dashed border-slate-300 text-slate-400 font-bold">
                                Không tìm thấy phiếu đề nghị nào khớp với từ khóa tìm kiếm.
                            </div>
                        ) : (
                            filteredList.map((item) => {
                                const displayTitle = getDisplayTitle(item);
                                
                                return (
                                    <div 
                                        id={"row-" + item.id}
                                        key={item.id} 
                                        className={`bg-white rounded-2xl shadow-sm border border-slate-200 p-6 flex flex-col lg:flex-row justify-between items-start lg:items-center gap-6 hover:shadow-md transition-all duration-300 group cursor-pointer hover:border-indigo-300 select-none`}
                                        onClick={() => openPrintPreview(item)}
                                        onDoubleClick={() => {
                                            if (item.status === 'ĐÃ XONG' || item.status?.toUpperCase() === 'ACCOUNTED') {
                                                if (onNavigateToHistoryWithId) {
                                                    onNavigateToHistoryWithId(item.id);
                                                } else if (onNavigateToProject && item.project_name) {
                                                    onNavigateToProject(item.project_name);
                                                }
                                            }
                                        }}
                                    >
                                        <div className="flex-1 space-y-3">
                                            <div className="flex items-center gap-3">
                                                <span className={`px-2.5 py-1 rounded-lg text-[10px] font-black uppercase border ${getStatusStyle(item.status)}`}>
                                                    {item.status}
                                                </span>
                                                <span className="font-mono text-xs text-slate-400">#{item.id.slice(0,8)}</span>
                                                <span className="text-xs text-slate-400">{formatDateTimeVN(item.created_at)}</span>
                                            </div>
                                            <h4 className="font-bold text-slate-800 text-lg">
                                                [{item.doc_type}] {displayTitle}
                                            </h4>
                                            <div className="flex flex-wrap gap-4 text-sm text-slate-600 font-medium">
                                                <div className="flex items-center gap-1.5"><User size={14} className="text-slate-400" /> {item.recipient}</div>
                                                <div className="flex items-center gap-1.5"><span className="font-bold text-blue-700">{formatCurrency(item.total_amount)} VNĐ</span></div>
                                                <div className="flex items-center gap-1.5 bg-slate-50 px-2 py-0.5 rounded border text-slate-500">{item.project_name}</div>
                                            </div>
                                            {(() => {
                                                let parsedReason = {};
                                                try { parsedReason = typeof item.reason === 'string' ? JSON.parse(item.reason) : (item.reason || {}); } catch(e){}
                                                const explanationFiles = Array.isArray(parsedReason?.explanationFiles) ? parsedReason.explanationFiles : [];
                                                if (explanationFiles.length === 0) return null;
                                                return (
                                                    <div className="flex flex-wrap items-center gap-2 pt-1" onClick={(e) => e.stopPropagation()}>
                                                        <span className="text-[11px] font-bold text-red-600 bg-red-50 border border-red-200 px-2 py-0.5 rounded-md flex items-center gap-1">
                                                            <FileText size={12} /> {explanationFiles.length} file giải trình:
                                                        </span>
                                                        {explanationFiles.map((f, fIdx) => (
                                                            <a 
                                                                key={fIdx} 
                                                                href={f.url} 
                                                                target="_blank" 
                                                                rel="noopener noreferrer" 
                                                                className="text-xs font-bold text-blue-600 hover:text-blue-800 hover:bg-blue-100 bg-blue-50 border border-blue-200 px-2 py-0.5 rounded-md flex items-center gap-1 transition shadow-sm"
                                                                title={`Mở file giải trình: ${f.name}`}
                                                            >
                                                                <FileText size={12} className="text-red-500" />
                                                                <span className="max-w-[150px] truncate">{f.name || `File ${fIdx + 1}`}</span>
                                                            </a>
                                                        ))}
                                                    </div>
                                                );
                                            })()}
                                        </div>

                                        <div onClick={(e) => e.stopPropagation()} className="flex flex-wrap items-center gap-3 w-full lg:w-auto mt-4 lg:mt-0">
                                            {showApproveButtons && (
                                                <>
                                                    {item.status === STATUSES.WAITING_QS && canApproveQS && (
                                                        <>
                                                            <button onClick={() => handleApproveQS(item)} className="flex-1 lg:flex-none whitespace-nowrap bg-blue-600 text-white px-3 sm:px-6 py-2 rounded-xl font-bold hover:bg-blue-700 transition flex items-center gap-1.5 sm:gap-2 justify-center shadow-lg shadow-blue-600/20"><Check size={18}/> Duyệt</button>
                                                            <button onClick={() => onUpdateStatus(item.id, STATUSES.REJECTED)} className="flex-1 lg:flex-none whitespace-nowrap bg-red-50 text-red-600 px-3 sm:px-6 py-2 rounded-xl font-bold hover:bg-red-600 hover:text-white transition flex items-center gap-1.5 sm:gap-2 justify-center border border-red-100"><X size={18}/> Từ chối</button>
                                                        </>
                                                    )}
                                                    {item.status === STATUSES.WAITING_ACC && canApproveKT && (
                                                        <>
                                                            <button onClick={() => onUpdateStatus(item.id, STATUSES.WAITING_PRINT)} className="flex-1 lg:flex-none whitespace-nowrap bg-blue-600 text-white px-3 sm:px-6 py-2 rounded-xl font-bold hover:bg-blue-700 transition flex items-center gap-1.5 sm:gap-2 justify-center shadow-lg shadow-blue-600/20"><Check size={18}/> Duyệt</button>
                                                            <button onClick={() => onUpdateStatus(item.id, STATUSES.REJECTED)} className="flex-1 lg:flex-none whitespace-nowrap bg-red-50 text-red-600 px-3 sm:px-6 py-2 rounded-xl font-bold hover:bg-red-600 hover:text-white transition flex items-center gap-1.5 sm:gap-2 justify-center border border-red-100"><X size={18}/> Từ chối</button>
                                                        </>
                                                    )}
                                                </>
                                            )}
                                            {currentUser?.role?.toUpperCase() === 'ADMIN' && item.status !== STATUSES.WAITING_QS && item.status !== STATUSES.DRAFT && (
                                                <button onClick={() => handleRevertToWaitingQS(item)} className="flex-1 lg:flex-none whitespace-nowrap bg-amber-50 text-amber-600 px-3 sm:px-6 py-2 rounded-xl font-bold hover:bg-amber-600 hover:text-white transition flex items-center gap-1.5 sm:gap-2 justify-center border border-amber-100" title="Hoàn tác về trạng thái ban đầu"><RotateCcw size={18}/> Hoàn tác</button>
                                            )}
                                            {showApproveButtons && item.status === STATUSES.WAITING_PRINT && (
                                                <button onClick={() => {
                                                    onUpdateStatus(item.id, item.doc_type === 'Đơn Vật Tư' ? STATUSES.PAID : STATUSES.APPROVED);
                                                    openPrintPreview(item);
                                                }} className="flex-1 lg:flex-none whitespace-nowrap bg-purple-600 text-white px-3 sm:px-6 py-2 rounded-xl font-bold hover:bg-purple-700 transition flex items-center gap-1.5 sm:gap-2 justify-center shadow-lg shadow-purple-600/20"><Printer size={18}/> Chưa in</button>
                                            )}
                                            {canEditAnyDntt && item.doc_type !== 'Đơn Vật Tư' && ![STATUSES.REJECTED, STATUSES.DRAFT, STATUSES.PAID, STATUSES.ACCOUNTED].includes(item.status) && (
                                                <button onClick={() => handleEditItem(item)} className="flex-1 lg:flex-none whitespace-nowrap bg-teal-50 text-teal-600 px-3 sm:px-6 py-2 rounded-xl font-bold hover:bg-teal-600 hover:text-white transition flex items-center gap-1.5 sm:gap-2 justify-center border border-teal-100" title="Sửa trực tiếp phiếu, không cần từ chối">
                                                    <Edit3 size={18}/> Sửa
                                                </button>
                                            )}
                                            {item.status === STATUSES.REJECTED && (currentUser?.username === item.created_by || currentUser?.role?.toUpperCase() === 'ADMIN') && (
                                                <button onClick={() => handleEditItem(item)} className="flex-1 lg:flex-none whitespace-nowrap bg-teal-50 text-teal-600 px-3 sm:px-6 py-2 rounded-xl font-bold hover:bg-teal-600 hover:text-white transition flex items-center gap-1.5 sm:gap-2 justify-center border border-teal-100">
                                                    <Send size={18}/> Sửa & Gửi lại
                                                </button>
                                            )}
                                            {showApproveButtons && item.status === STATUSES.APPROVED && canPay && (
                                                <button 
                                                    onClick={() => { 
                                                        let c = '';
                                                        try {
                                                            const p = typeof item.reason === 'string' ? JSON.parse(item.reason || '{}') : (item.reason || {});
                                                            p.project = item.project_name || p.project;
                                                            c = typeof getTransferContent === 'function' ? getTransferContent(p) : (item.project_name || '');
                                                        } catch(e) { c = item.project_name || ''; }
                                                        
                                                        const unaccented = String(c || '').normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/đ/g, "d").replace(/Đ/g, "D");
                                                        setQrTransferContent(unaccented);
                                                        setQrPaymentModal(item); 
                                                        setActiveQrIndex(null); 
                                                    }} 
                                                    className="flex-1 lg:flex-none whitespace-nowrap bg-indigo-600 text-white px-4 sm:px-8 py-2.5 rounded-xl font-bold hover:bg-indigo-700 transition flex items-center gap-2 justify-center shadow-lg shadow-indigo-600/20"
                                                >
                                                    <Coins size={18}/> Tiến hành thanh toán
                                                </button>
                                            )}
                                            {showApproveButtons && item.status === STATUSES.PAID && canAccount && (
                                                <button 
                                                    onClick={() => openDistributeModal(item)} 
                                                    className="flex-1 lg:flex-none whitespace-nowrap bg-amber-500 text-white px-4 sm:px-8 py-2.5 rounded-xl font-bold hover:bg-amber-600 transition flex items-center gap-2 justify-center shadow-lg shadow-amber-500/20 animate-pulse hover:animate-none"
                                                >
                                                    <FileText size={18}/> Phân phối & Hạch toán
                                                </button>
                                            )}
                                            {(() => {
                                                if (isKeToan && item.status === STATUSES.WAITING_QS) return null;
                                                return (
                                                    <button 
                                                        onClick={() => openPrintPreview(item)} 
                                                        className="p-2 text-slate-400 hover:text-blue-600 hover:bg-blue-50 rounded-xl transition" 
                                                        title="In phiếu"
                                                    >
                                                        <Printer size={20}/>
                                                    </button>
                                                );
                                            })()}
                                            {(() => {
                                                const isPendingDelete = deleteRequests.some(r => r.original_table === 'approval_requests' && r.record_id === item.id);
                                                if (isPendingDelete) {
                                                    return (
                                                        <span className="px-2 py-1 text-[11px] font-bold bg-amber-50 text-amber-700 border border-amber-200 rounded whitespace-nowrap self-center">
                                                            Chờ xóa
                                                        </span>
                                                    );
                                                }
                                                const isAuthorizer = currentUser?.role?.toUpperCase() === 'ADMIN';
                                                return (
                                                    <button 
                                                        onClick={() => { 
                                                            if (isAuthorizer) {
                                                                setConfirmModal({
                                                                    isOpen: true,
                                                                    message: 'Bạn có chắc chắn muốn chuyển phiếu này vào thùng rác?',
                                                                    onConfirm: () => {
                                                                        setConfirmModal({ isOpen: false, message: '', onConfirm: null });
                                                                        onDeleteApproval(item.id);
                                                                    }
                                                                });
                                                            } else {
                                                                onDeleteApproval(item.id);
                                                            }
                                                        }} 
                                                        className="p-2 text-slate-400 hover:text-red-500 hover:bg-red-50 rounded-xl transition" 
                                                        title={isAuthorizer ? "Chuyển vào thùng rác" : "Đề nghị xóa phiếu"}
                                                    >
                                                        <Trash2 size={20}/>
                                                    </button>
                                                );
                                            })()}
                                        </div>
                                    </div>
                                );
                            })
                        )}
                    </div>
                </div>
            )}

            {/* Modal Quét Mã QR Thanh Toán */}
            {qrPaymentModal && (
                <div className="fixed inset-0 bg-slate-900/70 backdrop-blur-sm z-[1000] flex items-center justify-center p-4">
                    <ErrorBoundary onReset={() => setQrPaymentModal(null)} resetText="Đóng modal">
                        <div className="bg-white rounded-3xl shadow-2xl max-w-md w-full overflow-hidden animate-in zoom-in-95">
                            <header className="bg-slate-900 text-white p-4 flex justify-between items-center">
                                <h3 className="font-black flex items-center gap-2 text-lg"><Coins size={20}/> Thanh Toán Phiếu</h3>
                                <button onClick={() => setQrPaymentModal(null)} className="text-slate-400 hover:text-white transition"><X/></button>
                            </header>
                            <div className="p-6 flex flex-col items-center">
                                {(() => {
                                    let itemData = {};
                                    try {
                                        itemData = typeof qrPaymentModal.reason === 'string' ? JSON.parse(qrPaymentModal.reason || '{}') : (qrPaymentModal.reason || {});
                                    } catch(e) {}
                                    
                                    const isBank = itemData.paymentMethod === 'chuyen_khoan';
                                    
                                    if (!isBank) {
                                        return (
                                            <div className="text-center">
                                                <div className="w-16 h-16 bg-amber-100 text-amber-500 rounded-full flex items-center justify-center mx-auto mb-4">
                                                    <AlertCircle size={32} />
                                                </div>
                                                <p className="font-bold text-slate-700 mb-2">Không có thông tin chuyển khoản</p>
                                                <p className="text-sm text-slate-500 mb-6">Phiếu này thanh toán bằng tiền mặt.</p>
                                                <button 
                                                    onClick={() => {
                                                        onUpdateStatus(qrPaymentModal.id, STATUSES.PAID);
                                                        setQrPaymentModal(null);
                                                    }}
                                                    className="w-full bg-indigo-600 text-white py-3 rounded-xl font-bold shadow-lg hover:bg-indigo-700 transition"
                                                >
                                                    Xác nhận ĐÃ THANH TOÁN
                                                </button>
                                            </div>
                                        );
                                    }

                                    const isNoBankRequired = itemData.docType === 'TTL' || itemData.docType === 'DNTUCH' || itemData.docType === 'Đơn Vật Tư';

                                    if (!isNoBankRequired && !itemData.bankAccountNumber) {
                                        return (
                                            <div className="text-center">
                                                <div className="w-16 h-16 bg-amber-100 text-amber-500 rounded-full flex items-center justify-center mx-auto mb-4">
                                                    <AlertCircle size={32} />
                                                </div>
                                                <p className="font-bold text-slate-700 mb-2">Chưa nhập số tài khoản</p>
                                                <p className="text-sm text-slate-500 mb-6">Phiếu này thanh toán chuyển khoản nhưng chưa có số tài khoản.</p>
                                                <button onClick={() => setQrPaymentModal(null)} className="w-full py-2.5 text-slate-500 font-bold hover:bg-slate-50 rounded-xl transition">Đóng lại</button>
                                            </div>
                                        );
                                    }

                                    const amount = qrPaymentModal.total_amount || 0;

                                    return (
                                        <>
                                            {!isNoBankRequired ? (
                                                <>
                                                    <div className="w-full bg-slate-50 rounded-2xl p-4 mb-4 border border-slate-100 space-y-2">
                                                        <div className="flex justify-between items-center pb-2 border-b border-slate-200 border-dashed">
                                                            <span className="text-slate-500 font-bold text-xs uppercase">Số tiền</span>
                                                            <span className="font-black text-lg text-slate-800">{formatCurrency(amount)} VNĐ</span>
                                                        </div>
                                                        <div className="flex justify-between items-center pb-2 border-b border-slate-200 border-dashed">
                                                            <span className="text-slate-500 font-bold text-xs uppercase">Người lập</span>
                                                            <span className="font-bold text-sm text-slate-700 uppercase">{qrPaymentModal.created_by || '-'}</span>
                                                        </div>
                                                        <div className="flex justify-between items-center pb-2 border-b border-slate-200 border-dashed">
                                                            <span className="text-slate-500 font-bold text-xs uppercase">Công trình</span>
                                                            <span className="font-bold text-sm text-slate-700 uppercase">{qrPaymentModal.project_name || itemData.project || '-'}</span>
                                                        </div>

                                                        <div className="flex justify-between items-center">
                                                            <span className="text-slate-500 font-bold text-xs uppercase">Người nhận</span>
                                                            <span className="font-bold text-sm text-slate-700 uppercase">{itemData.bankAccountName || itemData.recipient || '-'}</span>
                                                        </div>
                                                    </div>
                                                    
                                                    <div className="p-2 bg-slate-50 rounded-2xl border-2 border-dashed border-slate-200 mb-6">
                                                        <img src={`https://img.vietqr.io/image/${String(itemData.bankName || '').split('-')[0]?.trim()}-${String(itemData.bankAccountNumber || '').replace(/\s/g, '')}-compact2.png?amount=${amount}&accountName=${encodeURIComponent(String(itemData.bankAccountName || ''))}`} alt="VietQR" className="w-56 h-56 object-contain rounded-xl bg-white mx-auto" />
                                                    </div>
                                                </>
                                            ) : (
                                                <div className="w-full mb-6 max-h-[60vh] overflow-y-auto custom-scrollbar pr-2">
                                                    <h4 className="font-black text-slate-800 mb-3 text-center">Danh sách đối tượng</h4>
                                                    <div className="space-y-3">
                                                        {Array.isArray(itemData.items) && itemData.items.map((emp, index) => {
                                                            const isActive = activeQrIndex === index;
                                                            const empAcc = String(emp?.bankAccountNumber || '').replace(/\s/g, '');
                                                            const empBank = String(emp?.bankName || '').split('-')[0]?.trim();
                                                            const qrUrl = empAcc && empBank ? `https://img.vietqr.io/image/${empBank}-${empAcc}-compact2.png?amount=${emp?.amount || 0}&accountName=${encodeURIComponent(String(emp?.bankAccountName || ''))}` : null;
                                                            return (
                                                                <div key={index} className="border border-slate-200 rounded-xl overflow-hidden">
                                                                    <div 
                                                                        className={`p-3 flex justify-between items-center cursor-pointer hover:bg-slate-50 transition ${isActive ? 'bg-blue-50/50' : ''}`}
                                                                        onClick={() => {
                                                                            if (isActive) setActiveQrIndex(null);
                                                                            else {
                                                                                const c = (qrPaymentModal.project_name || itemData.project || '') + ' ' + (emp?.content || 'Tam ung co huu');
                                                                                const unaccented = String(c || '').normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/đ/g, "d").replace(/Đ/g, "D");
                                                                                setQrTransferContent(unaccented);
                                                                                setActiveQrIndex(index);
                                                                            }
                                                                        }}
                                                                    >
                                                                        <div>
                                                                            <div className="font-bold text-slate-800 text-sm">{emp?.content || 'Không tên'}</div>
                                                                            <div className="text-xs text-slate-500">{emp?.bankName} - {emp?.bankAccountNumber}</div>
                                                                        </div>
                                                                        <div className="font-black text-blue-700">{formatCurrency(emp?.amount)}đ</div>
                                                                    </div>
                                                                    {isActive && qrUrl && (
                                                                        <div className="p-4 bg-slate-50 border-t border-slate-200 flex justify-center">
                                                                            <img src={qrUrl} alt="QR" className="w-48 h-48 rounded-lg bg-white shadow-sm" />
                                                                        </div>
                                                                    )}
                                                                    {isActive && !qrUrl && (
                                                                        <div className="p-4 bg-red-50 text-red-600 text-xs text-center border-t border-slate-200">
                                                                            Đối tượng này chưa nhập đủ số tài khoản và ngân hàng.
                                                                        </div>
                                                                    )}
                                                                </div>
                                                            );
                                                        })}
                                                    </div>
                                                </div>
                                            )}
                                            
                                            <div className="w-full space-y-3">
                                                <button 
                                                    onClick={() => {
                                                        onUpdateStatus(qrPaymentModal.id, STATUSES.PAID);
                                                        setQrPaymentModal(null);
                                                    }}
                                                    className="w-full bg-emerald-600 text-white py-3.5 rounded-xl font-black shadow-lg shadow-emerald-600/20 hover:bg-emerald-700 hover:-translate-y-0.5 transition-all flex justify-center items-center gap-2"
                                                >
                                                    <CheckCircle2 size={20} /> XÁC NHẬN ĐÃ CHUYỂN KHOẢN {(qrPaymentModal?.doc_type === 'TTL' || qrPaymentModal?.doc_type === 'DNTUCH') && 'TOÀN BỘ'}
                                                </button>
                                                <button 
                                                    onClick={() => setQrPaymentModal(null)}
                                                    className="w-full py-2.5 text-slate-500 font-bold hover:bg-slate-50 rounded-xl transition"
                                                >
                                                    Đóng lại
                                                </button>
                                            </div>
                                        </>
                                    );
                                })()}
                            </div>
                        </div>
                    </ErrorBoundary>
                </div>
            )}

            {/* Modal Phân bổ chi phí */}
            {distributeItem && (
                <div className="fixed inset-0 bg-slate-900/70 backdrop-blur-md z-[1000] flex items-center justify-center p-4 overflow-y-auto">
                    <div className="bg-white rounded-3xl shadow-2xl w-full max-w-4xl overflow-hidden my-auto animate-in zoom-in-95 duration-300">
                        <header className="bg-slate-900 text-white p-4 sm:p-8 flex justify-between items-start gap-4">
                            <div>
                                <div className="flex items-center gap-3 mb-2">
                                    <Archive className="text-amber-500" />
                                    <h3 className="text-xl sm:text-2xl font-black uppercase tracking-tight">Hạch Toán Chi Phí</h3>
                                </div>
                                <p className="text-slate-400 text-xs sm:text-sm">
                                    Phiếu: <span className="text-white font-bold">#{(distributeItem?.id || '').slice(0,8)}</span> | 
                                    Công trình: <span className="text-white font-bold">{distributeItem?.project_name || '-'}</span> | 
                                    Tổng tiền: <span className="text-amber-400 font-black">{formatCurrency(distributeItem?.total_amount)}</span>
                                </p>
                            </div>
                            <button onClick={() => setDistributeItem(null)} className="p-2 bg-slate-800 rounded-xl text-slate-400 hover:text-white transition"><X /></button>
                        </header>
                        
                        <div className="p-4 sm:p-8 max-h-[60vh] overflow-y-auto custom-scrollbar bg-slate-50">
                            {(() => {
                                let expFiles = [];
                                try {
                                    if (typeof distributeItem?.reason === 'string' && distributeItem.reason.startsWith('{')) {
                                        const parsed = JSON.parse(distributeItem.reason);
                                        if (Array.isArray(parsed?.explanationFiles)) expFiles = parsed.explanationFiles;
                                    } else if (distributeItem?.reason && typeof distributeItem.reason === 'object') {
                                        if (Array.isArray(distributeItem.reason.explanationFiles)) expFiles = distributeItem.reason.explanationFiles;
                                    }
                                } catch (e) {}
                                if (expFiles.length === 0) return null;
                                return (
                                    <div className="mb-6 p-4 bg-amber-50/90 border-2 border-amber-200/80 rounded-2xl flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 shadow-sm">
                                        <div className="flex items-center gap-3">
                                            <div className="p-2.5 bg-amber-500 text-white rounded-xl shrink-0 shadow-sm">
                                                <FileText size={20} />
                                            </div>
                                            <div>
                                                <span className="font-black text-amber-950 text-sm uppercase tracking-wide flex items-center gap-2">
                                                    File PDF Giải Trình Đính Kèm ({expFiles.length} file)
                                                </span>
                                                <p className="text-xs text-amber-800 mt-0.5">Kế toán có thể bấm mở để xem hoặc in trực tiếp hồ sơ giải trình chi phí</p>
                                            </div>
                                        </div>
                                        <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
                                            {expFiles.map((file, idx) => (
                                                <a
                                                    key={idx}
                                                    href={file.url}
                                                    target="_blank"
                                                    rel="noreferrer"
                                                    className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-white border border-amber-300 rounded-xl text-xs font-bold text-amber-900 hover:bg-amber-100 hover:border-amber-400 transition shadow-sm"
                                                    title={`Xem file: ${file.name}`}
                                                >
                                                    <Paperclip size={13} className="text-amber-600 shrink-0" />
                                                    <span className="max-w-[160px] truncate">{file.name}</span>
                                                    <ExternalLink size={12} className="text-amber-500 shrink-0" />
                                                </a>
                                            ))}
                                        </div>
                                    </div>
                                );
                            })()}

                            {distributeItem.doc_type === 'Đơn Vật Tư' && (
                                <div className="mb-6 flex flex-wrap gap-6 bg-white p-4 rounded-xl border border-slate-200 shadow-sm">
                                    <label className="flex items-center gap-2 cursor-pointer font-bold text-slate-700">
                                        <input 
                                            type="radio" 
                                            name="distributeOpt" 
                                            value="auto" 
                                            checked={distributeOption === 'auto'} 
                                            onChange={() => handleDistributeOptionChange('auto')} 
                                            className="w-4 h-4 text-blue-600 focus:ring-blue-500" 
                                        /> 
                                        Lấy theo số tiền từ đơn vật tư
                                    </label>
                                    <label className="flex items-center gap-2 cursor-pointer font-bold text-slate-700">
                                        <input 
                                            type="radio" 
                                            name="distributeOpt" 
                                            value="manual" 
                                            checked={distributeOption === 'manual'} 
                                            onChange={() => handleDistributeOptionChange('manual')} 
                                            className="w-4 h-4 text-blue-600 focus:ring-blue-500" 
                                        /> 
                                        Nhập số tiền bằng tay
                                    </label>
                                </div>
                            )}
                            <div className="space-y-4">
                                {distributionData.map((d, idx) => (
                                    <div key={idx} className="bg-white p-4 sm:p-5 rounded-2xl shadow-sm border border-slate-200 flex flex-col gap-4">
                                        <div className="flex flex-col md:flex-row gap-4 sm:gap-6 items-stretch md:items-center">
                                            <div className="flex-1">
                                                <p className="text-[10px] sm:text-xs text-slate-400 font-bold uppercase mb-1">Nội dung đề nghị {idx + 1}</p>
                                                <p className="font-bold text-slate-800 leading-tight text-sm sm:text-base">{d.content}</p>
                                                {d.note && <p className="text-xs text-slate-500 mt-1 italic">Ghi chú: {d.note}</p>}
                                            </div>
                                            <div className="w-full md:w-64">
                                                <p className="text-[10px] text-slate-400 font-black uppercase mb-1.5 ml-1">Chọn mã chi phí phân phối</p>
                                                <select 
                                                    className="w-full bg-slate-50 border-2 border-slate-100 rounded-xl px-4 py-3 text-sm font-black text-blue-700 outline-none focus:border-blue-500 focus:bg-white transition"
                                                    value={d.code}
                                                    onChange={(e) => {
                                                        const newData = [...distributionData];
                                                        newData[idx].code = e.target.value;
                                                        setDistributionData(newData);
                                                    }}
                                                >
                                                    {EXPENSE_CATEGORIES.map(cat => (
                                                        <option key={cat.code} value={cat.code}>{cat.code} - {cat.name}</option>
                                                    ))}
                                                </select>
                                            </div>
                                            <div className="w-full md:w-40">
                                                <p className="text-[10px] text-slate-400 font-black uppercase mb-1.5 mr-1 text-right">Thành tiền</p>
                                                <input 
                                                    type="text"
                                                    value={d.amount ? formatCurrency(d.amount) : ''}
                                                    onChange={(e) => {
                                                        const newData = [...distributionData];
                                                        newData[idx].amount = parseVietnameseNumber(e.target.value);
                                                        setDistributionData(newData);
                                                    }}
                                                    disabled={distributeItem.doc_type === 'Đơn Vật Tư' && distributeOption === 'auto'}
                                                    className={`w-full text-right bg-slate-50 border-2 border-slate-100 rounded-xl px-3 py-2 text-base font-bold text-slate-900 focus:border-blue-500 focus:bg-white outline-none transition ${distributeItem.doc_type === 'Đơn Vật Tư' && distributeOption === 'auto' ? 'opacity-60 bg-slate-200 cursor-not-allowed border-slate-300' : ''}`}
                                                    placeholder="0"
                                                />
                                            </div>
                                        </div>
                                        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 sm:gap-4 pt-4 border-t border-slate-100">
                                            <div>
                                                <p className="text-[10px] text-blue-600 font-black uppercase mb-1.5 ml-1 flex items-center gap-1">
                                                    <Calendar size={12} className="text-blue-500"/> Ngày hạch toán
                                                </p>
                                                <input 
                                                    type="date"
                                                    value={d.accountingDate || hachToanDate}
                                                    onChange={(e) => {
                                                        const val = e.target.value;
                                                        const newData = [...distributionData];
                                                        newData[idx].accountingDate = val;
                                                        setDistributionData(newData);
                                                        if (distributionData.length === 1) {
                                                            setHachToanDate(val);
                                                        }
                                                    }}
                                                    className="w-full bg-blue-50/40 border-2 border-blue-100 rounded-xl px-4 py-3 text-sm font-bold text-blue-900 outline-none focus:border-blue-500 focus:bg-white transition"
                                                />
                                            </div>
                                            <div>
                                                <p className="text-[10px] text-slate-400 font-black uppercase mb-1.5 ml-1">Ngày hóa đơn</p>
                                                <input 
                                                    type="date"
                                                    value={d.invoiceDate}
                                                    onChange={(e) => {
                                                        const newData = [...distributionData];
                                                        newData[idx].invoiceDate = e.target.value;
                                                        setDistributionData(newData);
                                                    }}
                                                    className="w-full bg-slate-50 border-2 border-slate-100 rounded-xl px-4 py-3 text-sm font-bold text-slate-700 outline-none focus:border-blue-500 focus:bg-white transition"
                                                />
                                            </div>
                                            <div>
                                                <p className="text-[10px] text-slate-400 font-black uppercase mb-1.5 ml-1">Số hóa đơn</p>
                                                <input 
                                                    type="text"
                                                    value={d.invoiceNumber}
                                                    onChange={(e) => {
                                                        const newData = [...distributionData];
                                                        newData[idx].invoiceNumber = e.target.value;
                                                        setDistributionData(newData);
                                                    }}
                                                    className="w-full bg-slate-50 border-2 border-slate-100 rounded-xl px-4 py-3 text-sm font-bold text-slate-700 outline-none focus:border-blue-500 focus:bg-white transition"
                                                    placeholder="Nhập số hóa đơn..."
                                                />
                                            </div>
                                            <div>
                                                <p className="text-[10px] text-slate-400 font-black uppercase mb-1.5 ml-1">Tài khoản đối ứng</p>
                                                <select
                                                    value={d.correspondingAccount}
                                                    onChange={(e) => {
                                                        const newData = [...distributionData];
                                                        newData[idx].correspondingAccount = e.target.value;
                                                        setDistributionData(newData);
                                                    }}
                                                    className="w-full bg-slate-50 border-2 border-slate-100 rounded-xl px-4 py-3 text-sm font-bold text-slate-700 outline-none focus:border-blue-500 focus:bg-white transition"
                                                >
                                                    <option value="331">331 - Phải trả cho người bán</option>
                                                    <option value="1111">1111 - Tiền mặt</option>
                                                    <option value="1121">1121 - Tiền gửi ngân hàng</option>
                                                    <option value="141">141 - Tạm ứng</option>
                                                    <option value="333">333 - Thuế và các khoản phải nộp</option>
                                                    <option value="3388">3388 - Phải trả, phải nộp khác</option>
                                                </select>
                                            </div>
                                            <div>
                                                <p className="text-[10px] text-slate-400 font-black uppercase mb-1.5 ml-1">Tên đối tượng</p>
                                                <input 
                                                    type="text"
                                                    value={d.recipient !== undefined ? d.recipient : (distributeItem?.recipient || '')}
                                                    onChange={(e) => {
                                                        const newData = [...distributionData];
                                                        newData[idx].recipient = e.target.value;
                                                        setDistributionData(newData);
                                                    }}
                                                    className="w-full bg-slate-50 border-2 border-slate-100 rounded-xl px-4 py-3 text-sm font-bold text-slate-700 outline-none focus:border-blue-500 focus:bg-white transition"
                                                    placeholder="Sửa tên đối tượng..."
                                                />
                                            </div>
                                        </div>

                                        {/* Cột PDF Hóa đơn đính kèm (Nhiều file) */}
                                        <div className="pt-4 border-t border-slate-100">
                                            <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-2 mb-2">
                                                <p className="text-[11px] text-slate-600 font-black uppercase flex items-center gap-1">
                                                    <FileText size={14} className="text-blue-500"/> PDF Hóa Đơn / Ảnh Hóa Đơn (Đính kèm nhiều file)
                                                </p>
                                                <label className="cursor-pointer bg-blue-50 hover:bg-blue-100 text-blue-600 text-xs font-bold px-3 py-1.5 rounded-lg border border-blue-200 transition flex items-center gap-1 shadow-sm">
                                                    <Plus size={14}/> Thêm file hóa đơn
                                                    <input 
                                                        type="file" 
                                                        multiple 
                                                        accept="application/pdf,image/*" 
                                                        className="hidden" 
                                                        onChange={async (e) => {
                                                            const files = Array.from(e.target.files || []);
                                                            e.target.value = '';
                                                            if (files.length === 0) return;

                                                            try {
                                                                const newFiles = await Promise.all(files.map(readInvoiceFile));
                                                                setDistributionData(prev => prev.map((item, itemIdx) => {
                                                                    if (itemIdx !== idx) return item;
                                                                    const existingFiles = Array.isArray(item.invoiceFiles) ? item.invoiceFiles : [];
                                                                    const existingKeys = new Set(existingFiles.map(file => file.key || getInvoiceFileKey(file)));
                                                                    const uniqueFiles = newFiles.filter(file => {
                                                                        if (existingKeys.has(file.key)) return false;
                                                                        existingKeys.add(file.key);
                                                                        return true;
                                                                    });

                                                                    return {
                                                                        ...item,
                                                                        invoiceFiles: [...existingFiles, ...uniqueFiles]
                                                                    };
                                                                }));
                                                            } catch (error) {
                                                                console.error('Read invoice files error:', error);
                                                            }
                                                        }}
                                                    />
                                                </label>
                                            </div>
                                            
                                            {/* File List */}
                                            {Array.isArray(d.invoiceFiles) && d.invoiceFiles.length > 0 ? (
                                                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 mt-2">
                                                    {d.invoiceFiles.map((file, fileIdx) => (
                                                        <div key={fileIdx} className="flex items-center justify-between p-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs">
                                                            <div className="flex items-center gap-2 overflow-hidden mr-2">
                                                                <FileText size={16} className="text-red-500 shrink-0"/>
                                                                <span className="font-bold text-slate-700 truncate" title={file.name}>{file.name}</span>
                                                            </div>
                                                            <div className="flex items-center gap-1 shrink-0">
                                                                <a 
                                                                    href={file.url} 
                                                                    target="_blank" 
                                                                    rel="noopener noreferrer" 
                                                                    className="px-2.5 py-1 bg-blue-50 text-blue-600 font-bold rounded-lg hover:bg-blue-100 transition text-[11px]"
                                                                >
                                                                    Xem
                                                                </a>
                                                                <button 
                                                                    type="button" 
                                                                    onClick={() => {
                                                                        setDistributionData(prev => {
                                                                            const newData = [...prev];
                                                                            newData[idx].invoiceFiles = newData[idx].invoiceFiles.filter((_, fIdx) => fIdx !== fileIdx);
                                                                            return newData;
                                                                        });
                                                                    }} 
                                                                    className="p-1 text-slate-400 hover:text-red-500 rounded-lg hover:bg-red-50 transition"
                                                                    title="Xóa file"
                                                                >
                                                                    <X size={14}/>
                                                                </button>
                                                            </div>
                                                        </div>
                                                    ))}
                                                </div>
                                            ) : (
                                                <p className="text-xs text-slate-400 italic">Chưa có PDF hóa đơn nào được đính kèm.</p>
                                            )}
                                        </div>
                                    </div>
                                ))}
                            </div>
                        </div>

                        <footer className="p-4 sm:p-6 bg-white border-t-2 border-slate-100 flex flex-col gap-5">
                            {/* Row 1: Date, Status & Total */}
                            <div className="flex flex-col sm:flex-row justify-between items-stretch sm:items-center gap-3 w-full">
                                <div className="flex items-center justify-between sm:justify-start gap-2.5 bg-blue-50/50 px-4 py-3 rounded-2xl border border-blue-100 flex-1">
                                    <span className="text-blue-900 font-bold text-sm whitespace-nowrap flex items-center gap-1.5">
                                        <Calendar size={16} className="text-blue-600 shrink-0" />
                                        Ngày hạch toán:
                                    </span>
                                    <input 
                                        type="date"
                                        value={hachToanDate}
                                        onChange={e => {
                                            const newDate = e.target.value;
                                            setHachToanDate(newDate);
                                            setDistributionData(prev => prev.map(d => ({ ...d, accountingDate: newDate })));
                                        }}
                                        className="bg-white border-2 border-blue-200/80 rounded-xl px-2.5 py-1.5 text-sm font-bold text-blue-900 outline-none focus:border-blue-500 transition-colors w-full sm:w-auto"
                                    />
                                </div>
                                <div className="flex items-center justify-between sm:justify-start gap-2.5 bg-slate-50 px-4 py-3 rounded-2xl border border-slate-200 flex-1">
                                    <span className="text-slate-500 font-bold text-sm whitespace-nowrap">Trạng thái thanh toán:</span>
                                    <select 
                                        value={hachToanThanhToanStatus}
                                        onChange={e => setHachToanThanhToanStatus(e.target.value)}
                                        className="bg-white border-2 border-slate-200 rounded-xl px-2 py-1.5 text-sm font-bold text-slate-700 outline-none focus:border-indigo-500 transition-colors w-full sm:w-auto min-w-[130px]"
                                    >
                                        <option value="ĐÃ XONG">Đã thanh toán</option>
                                        <option value="CHƯA XONG">Chưa thanh toán</option>
                                    </select>
                                </div>
                                <div className="flex items-center justify-between sm:justify-center gap-3 bg-amber-50 px-5 py-3 rounded-2xl border border-amber-100 flex-1">
                                    <span className="text-amber-800 font-bold text-sm uppercase whitespace-nowrap">Tổng phân bổ:</span>
                                    <span className="text-lg sm:text-xl font-black text-amber-900 whitespace-nowrap">{formatCurrency(distributionData.reduce((sum, d) => sum + (parseFloat(d.amount) || 0), 0))}</span>
                                </div>
                            </div>
                            
                            {/* Row 2: Buttons */}
                            <div className="flex gap-3 w-full justify-end">
                                <button 
                                    onClick={() => setDistributeItem(null)}
                                    className="px-6 sm:px-8 py-3.5 rounded-2xl font-bold text-slate-500 hover:bg-slate-100 transition text-sm sm:text-base whitespace-nowrap text-center"
                                >
                                    Để sau
                                </button>
                                <button 
                                    onClick={handleSaveDistribution}
                                    className="flex-1 sm:flex-none px-8 sm:px-12 py-3.5 rounded-2xl font-black bg-indigo-600 text-white shadow-xl shadow-indigo-600/30 hover:bg-indigo-700 hover:-translate-y-0.5 transition-all duration-200 text-sm sm:text-base whitespace-nowrap text-center"
                                >
                                    HOÀN TẤT HẠCH TOÁN
                                </button>
                            </div>
                        </footer>
                    </div>
                </div>
            )}

            {/* Modal In Phiếu (DNTT / DNTƯ) */}
            {printModal}



            <ConfirmModal 
                isOpen={confirmModal.isOpen} 
                message={confirmModal.message} 
                onConfirm={confirmModal.onConfirm} 
                onCancel={() => setConfirmModal({ isOpen: false, message: '', onConfirm: null })} 
            />
        </div>
    );
}

function Building2({size, className}) {
    return <svg xmlns="http://www.w3.org/2000/svg" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className={className}><rect width="16" height="20" x="4" y="2" rx="2" ry="2"/><path d="M9 22v-4h6v4"/><path d="M8 6h.01"/><path d="M16 6h.01"/><path d="M8 10h.01"/><path d="M16 10h.01"/><path d="M8 14h.01"/><path d="M16 14h.01"/><path d="M8 18h.01"/><path d="M16 18h.01"/></svg>;
}
